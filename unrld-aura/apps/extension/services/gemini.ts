import { createGoogleGenerativeAI } from '@ai-sdk/google';
import {
  actionSchemas, buildPrompt, createTask, parseAction, SYSTEM_PROMPT, type Model,
} from '@unrld-aura/agent-core';
import { generateText, tool, type ToolSet } from 'ai';
import type { z } from 'zod';
import type { Settings } from './settings';

// No execute functions: the agent loop runs actions itself, after the policy check.
const tools: ToolSet = Object.fromEntries(
  Object.entries(actionSchemas).map(([name, { description, schema }]) => [
    name,
    // Each entry has its own schema type; parseAction validates the reply.
    tool({ description, inputSchema: schema as z.ZodType<Record<string, unknown>> }),
  ]),
);

/** Turns provider errors into something the user can act on. */
function explain(error: unknown): Error {
  const e = ((error as { lastError?: unknown }).lastError ?? error) as { statusCode?: number; message?: string; name?: string };
  const hint: Record<number, string> = {
    400: 'Google rejected the request. Check the API key.',
    401: 'The API key was not accepted.',
    403: 'This key is not allowed to use the Gemini API.',
    404: 'That model name was not found. Change it in Settings.',
    429: 'Rate limit or quota reached. Wait a minute, or check your quota in Google AI Studio.',
    500: 'Google had a server error.',
    503: 'The model is overloaded. Try again shortly or pick another model.',
  };
  if (e.name === 'TimeoutError' || e.name === 'AbortError') return new Error('Gemini did not answer in time.');
  const status = e.statusCode ? `${hint[e.statusCode] ?? 'Request failed.'} [${e.statusCode}] ` : '';
  return new Error(`${status}${(e.message ?? String(error)).slice(0, 300)}`);
}

/** Sends the same tools the agent uses, so a rejected key, model or tool schema shows up here. */
export async function testConnection(settings: Settings): Promise<string> {
  const started = Date.now();
  const signal = AbortSignal.timeout(30_000);
  await geminiModel(settings).decide(
    {
      task: createTask('Connection test. Call finish with success true and summary "ok".'),
      observation: { documentId: '', url: '', title: '', text: '', elements: [], tabs: [] },
    },
    signal,
  );
  return `Connected. ${settings.model} replied in ${((Date.now() - started) / 1000).toFixed(1)} s.`;
}

/** Add providers (OpenAI, Ollama) by writing another function that returns a Model. */
export function geminiModel({ apiKey, model }: Settings): Model {
  const google = createGoogleGenerativeAI({ apiKey });
  return {
    async decide(context, signal) {
      const result = await generateText({
        model: google(model),
        instructions: SYSTEM_PROMPT,
        prompt: buildPrompt(context),
        tools,
        toolChoice: 'required',
        maxRetries: 1,
        abortSignal: signal,
      }).catch((error: unknown) => {
        throw explain(error);
      });
      const call = result.toolCalls[0];
      if (!call) throw new Error('The model did not choose an action');
      return parseAction(call.toolName, call.input);
    },
  };
}
