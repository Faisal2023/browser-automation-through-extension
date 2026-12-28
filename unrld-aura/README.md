# UNRLD AURA

A browser agent in Chrome's side panel. Type or hold the mic, and AURA plans, acts, checks the result and reports.

## Run it

Needs Node 22+, pnpm 10 and Chrome 116+.

```bash
pnpm install
pnpm build
```

1. Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**, pick `apps/extension/.output/chrome-mv3`.
2. Click the AURA icon, open Settings, paste a Gemini API key (from Google AI Studio).
3. Press **Test Gemini connection**. It should turn green.
4. Open a normal web page and give a command.

`pnpm dev` runs with live reload.

## Check it

```bash
pnpm typecheck
pnpm test        # agent loop, safety rules, page tools
pnpm build && pnpm test:e2e   # real Chrome, scripted model (needs Chrome for Testing or Chromium)
```

## Layout

| Path | What it holds |
| --- | --- |
| `packages/agent-core` | Actions (Zod), agent loop, state machine, safety policy, prompt, CSV. No Chrome APIs. |
| `packages/browser-tools` | Page snapshot and DOM actions. |
| `apps/extension` | Background runner, Chrome driver, Gemini provider, side panel. |
| `e2e` | Browser test. |

The planner, executor, observer, verifier and recovery folders in the spec are currently one loop in `agent.ts`; split it when a part grows.

## Safety model

Enforced in code, so a malicious page cannot talk the model out of it:

- Approval is required for send, pay, delete and similar clicks, form submits (except GET/search), closing tabs, and URLs carrying a lot of data to another site.
- Password, card and one-time-code fields are never read or filled.
- Only `http(s)` URLs can be opened.
- An action is rejected if the page reloaded or the element's label changed after it was inspected.

Limits:

- Risky-button detection matches **English** labels. An icon button with no label, or a label in another language, may not prompt. Turn on *Ask before every click* for accounts that matter.
- Page text, element labels and tab titles/URLs are sent to Google. Do not use it on confidential pages.
- The API key is in `chrome.storage.local`, unencrypted. Fine for your own use; a public release should proxy calls through a backend.

## Not built yet

- OpenAI and Ollama providers (implement `Model` in `services/`)
- Saved workflows, preferences and per-site memory
- Screenshots and visual fallback; iframes, shadow DOM and file uploads
- Backend, PostgreSQL sync, dashboard, Docker
- Keyboard command shortcuts
