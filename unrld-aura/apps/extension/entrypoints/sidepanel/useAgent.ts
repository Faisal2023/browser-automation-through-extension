import type { Task } from '@unrld-aura/agent-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PanelMessage, StateMessage } from '../../services/messages';

export function useAgent() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const port = useRef<ReturnType<typeof browser.runtime.connect> | null>(null);
  const alive = useRef(true);

  const connect = useCallback(() => {
    const next = browser.runtime.connect({ name: 'panel' });
    next.onMessage.addListener((message) => setTasks((message as StateMessage).tasks));
    // The service worker can be stopped when idle; reconnect to wake it.
    next.onDisconnect.addListener(() => {
      port.current = null;
      if (alive.current) setTimeout(() => alive.current && !port.current && connect(), 500);
    });
    port.current = next;
    return next;
  }, []);

  useEffect(() => {
    alive.current = true;
    connect();
    return () => {
      alive.current = false;
      port.current?.disconnect();
      port.current = null;
    };
  }, [connect]);

  const send = useCallback(
    (message: PanelMessage) => (port.current ?? connect()).postMessage(message),
    [connect],
  );

  return { tasks, send };
}
