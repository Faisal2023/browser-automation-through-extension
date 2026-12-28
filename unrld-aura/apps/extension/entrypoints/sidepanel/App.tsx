import { Mic, Send, Settings as SettingsIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { defaultSettings, loadSettings, saveSettings, type Settings } from '../../services/settings';
import { testConnection } from '../../services/gemini';
import { TaskCard } from './TaskCard';
import { useAgent } from './useAgent';
import { useSpeech } from './useSpeech';

export function App() {
  const { tasks, send } = useAgent();
  const [text, setText] = useState('');
  const [followUp, setFollowUp] = useState(false);
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [showSettings, setShowSettings] = useState(false);
  const speech = useSpeech(setText);
  const [check, setCheck] = useState<{ ok?: boolean; text: string }>();
  const spoken = useRef(new Set<string>());
  const primed = useRef(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void loadSettings().then((loaded) => {
      setSettings(loaded);
      setShowSettings(!loaded.apiKey);
    });
  }, []);

  // Read out only reports that arrive while the panel is open.
  useEffect(() => {
    for (const task of tasks) {
      const key = `${task.id}:${task.report}`;
      if (!task.report || spoken.current.has(key)) continue;
      spoken.current.add(key);
      if (primed.current && settings.speak) speechSynthesis.speak(new SpeechSynthesisUtterance(task.report));
    }
    if (tasks.length) primed.current = true;
    end.current?.scrollIntoView();
  }, [tasks, settings.speak]);

  const update = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    void saveSettings(next);
    setCheck(undefined);
  };

  const test = async () => {
    setCheck({ text: 'Testing…' });
    try {
      setCheck({ ok: true, text: await testConnection(settings) });
    } catch (error) {
      setCheck({ ok: false, text: error instanceof Error ? error.message : String(error) });
    }
  };

  const submit = () => {
    if (!text.trim()) return;
    send({ type: 'start', instruction: text.trim(), followUp });
    primed.current = true;
    setText('');
  };

  return (
    <main className="flex h-screen flex-col">
      <header className="flex items-center justify-between border-b border-neutral-800 p-3">
        <h1 className="font-semibold tracking-widest">UNRLD AURA <span className="text-xs font-normal text-neutral-500">v{browser.runtime.getManifest().version}</span></h1>
        <button className="btn" aria-label="Settings" onClick={() => setShowSettings(!showSettings)}>
          <SettingsIcon size={14} />
        </button>
      </header>

      {showSettings && (
        <section className="space-y-2 border-b border-neutral-800 p-3">
          <label className="block">
            Gemini API key
            <input className="field" type="password" value={settings.apiKey} onChange={(e) => update({ apiKey: e.target.value.trim() })} />
          </label>
          <label className="block">
            Model
            <input className="field" value={settings.model} onChange={(e) => update({ model: e.target.value.trim() })} />
          </label>
          <button className="btn" onClick={() => void test()} disabled={!settings.apiKey || check?.text === 'Testing…'}>
            Test Gemini connection
          </button>
          {check && (
            <p role="alert" className={`break-words ${check.ok === false ? 'text-red-400' : check.ok ? 'text-emerald-400' : 'text-neutral-400'}`}>
              {check.text}
            </p>
          )}
          <label className="flex gap-2">
            <input type="checkbox" checked={settings.strict} onChange={(e) => update({ strict: e.target.checked })} />
            Ask before every click and keystroke
          </label>
          <label className="flex gap-2">
            <input type="checkbox" checked={settings.speak} onChange={(e) => update({ speak: e.target.checked })} />
            Read reports aloud
          </label>
          <p className="text-xs text-neutral-500">
            The key stays in this browser. Page content from the tab AURA works on is sent to Google.
          </p>
        </section>
      )}

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {tasks.length === 0 && (
          <p className="text-neutral-500">
            Open a page, then tell AURA what to do. For example: "Extract the product names and prices on this page."
          </p>
        )}
        {tasks.map((task) => <TaskCard key={task.id} task={task} send={send} />)}
        <div ref={end} />
      </div>

      <footer className="space-y-2 border-t border-neutral-800 p-3">
        {speech.error && <p className="text-xs text-red-400">{speech.error}</p>}
        <textarea
          className="field resize-none"
          rows={3}
          aria-label="Command"
          placeholder={speech.listening ? 'Listening…' : 'What should AURA do?'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="flex items-center justify-between gap-2">
          <label className="flex gap-1 text-xs text-neutral-400">
            <input type="checkbox" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} />
            Follow up on last result
          </label>
          <div className="flex gap-2">
            <button
              className={`btn ${speech.listening ? 'btn-primary' : ''}`}
              disabled={!speech.supported}
              aria-label="Hold to talk"
              title="Hold to talk"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                speech.start();
              }}
              onPointerUp={speech.stop}
              onPointerCancel={speech.stop}
              onKeyDown={(e) => e.key === ' ' && !e.repeat && speech.start()}
              onKeyUp={(e) => e.key === ' ' && speech.stop()}
            >
              <Mic size={14} />
            </button>
            <button className="btn btn-primary" onClick={submit} disabled={!text.trim()}>
              <Send size={14} /> Run
            </button>
          </div>
        </div>
      </footer>
    </main>
  );
}
