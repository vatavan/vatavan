// Workers provide AsyncLocalStorage with the nodejs_als compatibility flag (wrangler.toml); vitest runs on Node.
declare module 'node:async_hooks' {
  export class AsyncLocalStorage<T> {
    run<R>(store: T, fn: () => R): R;
    getStore(): T | undefined;
  }
}
