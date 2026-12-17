/**
 * A tiny reactive store: signals, computed values and effects.
 * Enough for the UI to follow simulation parameters without a framework.
 */
type Listener = () => void;

let currentObserver: Set<Signal<unknown>> | null = null;
let batchDepth = 0;
const pending = new Set<Listener>();

export class Signal<T> {
  private listeners = new Set<Listener>();
  constructor(private v: T) {}

  get value(): T {
    currentObserver?.add(this as Signal<unknown>);
    return this.v;
  }

  set value(next: T) {
    if (Object.is(next, this.v)) return;
    this.v = next;
    this.notify();
  }

  /** Read without subscribing the current effect. */
  peek(): T {
    return this.v;
  }

  /** Force listeners to run, e.g. after mutating an object in place. */
  notify(): void {
    for (const l of [...this.listeners]) {
      if (batchDepth > 0) pending.add(l);
      else l();
    }
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

export const signal = <T>(v: T): Signal<T> => new Signal(v);

/**
 * Run `fn` now and again whenever a signal it read changes.
 * Returns a disposer.
 */
export function effect(fn: () => void): () => void {
  let unsubs: (() => void)[] = [];
  let disposed = false;
  const run = (): void => {
    if (disposed) return;
    for (const u of unsubs) u();
    unsubs = [];
    const prev = currentObserver;
    const deps = new Set<Signal<unknown>>();
    currentObserver = deps;
    try {
      fn();
    } finally {
      currentObserver = prev;
    }
    for (const d of deps) unsubs.push(d.subscribe(run));
  };
  run();
  return () => {
    disposed = true;
    for (const u of unsubs) u();
    unsubs = [];
  };
}

/** A derived signal that recomputes when its inputs change. */
export function computed<T>(fn: () => T): { readonly value: T; dispose(): void } {
  const s = new Signal<T>(undefined as T);
  const dispose = effect(() => {
    s.value = fn();
  });
  return {
    get value() {
      return s.value;
    },
    dispose,
  };
}

/** Group several writes so listeners run once at the end. */
export function batch(fn: () => void): void {
  batchDepth++;
  try {
    fn();
  } finally {
    batchDepth--;
    if (batchDepth === 0) {
      const ls = [...pending];
      pending.clear();
      for (const l of ls) l();
    }
  }
}
