import {bounded,limits} from './policy.ts';
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import type { FastifyInstance } from 'fastify';
import { HttpError } from './core.ts';

type Check = { expires:number; password: string; hash: string; resolve: (ok: boolean) => void; reject: (e: Error) => void };
declare module 'fastify' {
  interface FastifyInstance {
    checkPassword(password: string, hash: string): Promise<boolean>;
  }
}

// Share one bounded pool between student and staff logins. Never run bcrypt on the HTTP thread.
export function registerPasswords(app: FastifyInstance) {
  const cpus=availableParallelism();
  const limit=Math.min(cpus,bounded('PASSWORD_WORKERS',Math.max(1,Math.min(8,cpus-1)),8));
  const maxQueue=bounded('LOGIN_QUEUE',96,1100);
  const pending: Check[] = [];
  const workers = new Map<Worker, Check | null>();
  let closed = false;
  const busy = () => new HttpError(429, 'login_busy', 'ورود شلوغه. چند لحظه دیگه دوباره تلاش کن.');
  function dispatch() {
    while (pending.length && !closed) {
      let worker = [...workers].find(([, job]) => !job)?.[0];
      if (!worker) {
        if (workers.size >= limit) return;
        const w = new Worker(new URL('./password-worker.cjs', import.meta.url), { execArgv: [] });
        w.on('message', (ok: boolean) => {
          workers.get(w)?.resolve(ok);
          workers.set(w, null);
          dispatch();
        });
        w.on('error', err => app.log.error(err));
        w.on('exit', () => {
          workers.get(w)?.reject(busy());
          workers.delete(w);
          dispatch();
        });
        worker = w;
      }
      const job = pending.shift()!;
      if(Date.now()>=job.expires){ job.reject(busy());continue; }
      workers.set(worker, job);
      worker.postMessage({ password: job.password, hash: job.hash });
    }
  }
  app.decorate('checkPassword', (password: string, hash: string) => new Promise<boolean>((resolve, reject) => {
    if (closed || pending.length >= maxQueue) return reject(busy());
    pending.push({ expires:Date.now()+limits.standard-500,password, hash, resolve, reject });
    dispatch();
  }));
  app.addHook('onClose', async () => {
    closed = true;
    for (const task of pending.splice(0)) task.reject(busy());
    await Promise.all([...workers.keys()].map(w => w.terminate()));
  });
}
