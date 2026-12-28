import type { Task } from '@unrld-aura/agent-core';
import { openDB } from 'idb';

const db = openDB('aura', 1, {
  upgrade(database) {
    database.createObjectStore('tasks', { keyPath: 'id' });
  },
});

export const saveTask = async (task: Task) => {
  await (await db).put('tasks', task);
};

export const getTask = async (id: string) => (await db).get('tasks', id) as Promise<Task | undefined>;

export const listTasks = async () =>
  ((await (await db).getAll('tasks')) as Task[]).sort((a, b) => a.createdAt - b.createdAt);
