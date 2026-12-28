import { useRef, useState } from 'react';

interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  start(): void;
  stop(): void;
}

const Recognizer = (window as unknown as { webkitSpeechRecognition?: new () => Recognition })
  .webkitSpeechRecognition;

/** Push-to-talk on the Web Speech API. Swap this hook to use another speech provider. */
export function useSpeech(onText: (text: string) => void) {
  const current = useRef<Recognition | null>(null);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');

  function start() {
    if (!Recognizer || current.current) return;
    const recognition = new Recognizer();
    recognition.lang = navigator.language;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (e) =>
      onText(Array.from(e.results, (r) => r[0]?.transcript ?? '').join(''));
    recognition.onerror = (e) => {
      // A side panel cannot show the permission prompt, so ask from a normal tab.
      if (e.error === 'not-allowed') {
        setError('Allow the microphone in the tab that opened, then hold the button again.');
        void browser.tabs.create({ url: browser.runtime.getURL('/mic-permission.html') });
      } else if (e.error !== 'aborted' && e.error !== 'no-speech') {
        setError(`Voice input failed: ${e.error}`);
      }
    };
    recognition.onend = () => {
      current.current = null;
      setListening(false);
    };
    current.current = recognition;
    setError('');
    setListening(true);
    recognition.start();
  }

  return { supported: !!Recognizer, listening, error, start, stop: () => current.current?.stop() };
}
