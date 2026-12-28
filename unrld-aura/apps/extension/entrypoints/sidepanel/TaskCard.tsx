import { toCsv, type Task } from '@unrld-aura/agent-core';
import { Download, Pause, Play, RotateCcw, Square } from 'lucide-react';
import { useState } from 'react';
import type { PanelMessage } from '../../services/messages';

function downloadCsv(task: Task) {
  const url = URL.createObjectURL(new Blob(['\ufeff', toCsv(task.records)], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: url, download: 'aura-results.csv' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const tone: Record<Task['status'], string> = {
  queued: 'text-neutral-400',
  running: 'text-violet-400',
  paused: 'text-amber-400',
  awaiting_approval: 'text-amber-400',
  awaiting_user: 'text-amber-400',
  completed: 'text-emerald-400',
  failed: 'text-red-400',
  cancelled: 'text-neutral-500',
};

export function TaskCard({ task, send }: { task: Task; send: (m: PanelMessage) => void }) {
  const [answer, setAnswer] = useState('');
  const { id, status } = task;
  const live = status === 'running' || status === 'awaiting_approval' || status === 'awaiting_user';

  return (
    <article className="space-y-2 rounded-lg border border-neutral-800 p-3">
      <p className="font-medium whitespace-pre-wrap">{task.instruction}</p>
      <p className={`text-xs ${tone[status]}`} role="status">
        {status.replace('_', ' ')} · {task.steps.length} steps
        {task.records.length > 0 && ` · ${task.records.length} rows`}
      </p>

      {task.activity && status === 'running' && <p className="text-xs text-neutral-400">{task.activity}…</p>}
      {task.warning && <p className="text-xs break-words text-red-400">{task.warning}</p>}

      {task.plan.length > 0 && (
        <ol className="list-decimal pl-5 text-neutral-400">
          {task.plan.map((step, i) => <li key={i}>{step}</li>)}
        </ol>
      )}

      {task.steps.length > 0 && (
        <details className="text-xs text-neutral-400">
          <summary>Execution log</summary>
          <ul className="mt-1 space-y-1">
            {task.steps.map((s, i) => (
              <li key={i} className={s.result.ok ? '' : 'text-red-400'}>
                {s.action.name}: {s.result.detail}
              </li>
            ))}
          </ul>
        </details>
      )}

      {task.pending?.kind === 'approval' && (
        <div className="space-y-2 rounded-md border border-amber-600 p-2">
          <p className="break-words">{task.pending.message}</p>
          <div className="flex gap-2">
            <button className="btn btn-primary" onClick={() => send({ type: 'approve', id, ok: true })}>Allow</button>
            <button className="btn" onClick={() => send({ type: 'approve', id, ok: false })}>Don't allow</button>
          </div>
        </div>
      )}

      {task.pending?.kind === 'question' && (
        <form
          className="space-y-2 rounded-md border border-amber-600 p-2"
          onSubmit={(e) => {
            e.preventDefault();
            send({ type: 'answer', id, text: answer });
            setAnswer('');
          }}
        >
          <p>{task.pending.message}</p>
          <input className="field" aria-label="Your answer" value={answer} onChange={(e) => setAnswer(e.target.value)} />
          <button className="btn btn-primary" disabled={!answer.trim()}>Reply</button>
        </form>
      )}

      {task.report && <p className="rounded-md bg-neutral-900 p-2 whitespace-pre-wrap">{task.report}</p>}

      <div className="flex flex-wrap gap-2">
        {live && <button className="btn" onClick={() => send({ type: 'pause', id })}><Pause size={14} /> Pause</button>}
        {status === 'paused' && <button className="btn" onClick={() => send({ type: 'resume', id })}><Play size={14} /> Resume</button>}
        {(live || status === 'paused' || status === 'queued') && (
          <button className="btn" onClick={() => send({ type: 'stop', id })}><Square size={14} /> Stop</button>
        )}
        {(status === 'failed' || status === 'cancelled') && (
          <button className="btn" onClick={() => send({ type: 'retry', id })}><RotateCcw size={14} /> Retry</button>
        )}
        {task.records.length > 0 && (
          <button className="btn" onClick={() => downloadCsv(task)}><Download size={14} /> CSV</button>
        )}
      </div>
    </article>
  );
}
