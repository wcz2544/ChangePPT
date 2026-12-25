import type { SceneScopeHandle } from '../authoring/types.js';

interface SharedEntry {
  resource: { dispose: () => void };
  refCount: number;
}

export class SharedResourceRegistry {
  private readonly entries = new Map<string, SharedEntry>();

  acquire<T extends { dispose: () => void }>(key: string, factory: () => T): T {
    const existing = this.entries.get(key);
    if (existing) {
      existing.refCount += 1;
      return existing.resource as T;
    }
    const resource = factory();
    this.entries.set(key, { resource, refCount: 1 });
    return resource;
  }

  release(key: string): void {
    const existing = this.entries.get(key);
    if (!existing) return;
    existing.refCount -= 1;
    if (existing.refCount <= 0) {
      this.entries.delete(key);
      existing.resource.dispose();
    }
  }

  get activeCount(): number {
    return this.entries.size;
  }
}

export class SceneScope implements SceneScopeHandle {
  private readonly controller = new AbortController();
  private readonly tracked: Array<{ dispose: () => void }> = [];
  private readonly sharedKeys = new Map<string, { dispose: () => void }>();
  private readonly cleanups: Array<() => void> = [];
  private disposed = false;

  constructor(
    public readonly sceneId: string,
    private readonly shared: SharedResourceRegistry,
  ) {}

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get trackedCount(): number {
    return this.tracked.length;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  track<T extends { dispose: () => void }>(resource: T): T {
    if (this.disposed) {
      resource.dispose();
      return resource;
    }
    if (!this.tracked.includes(resource)) {
      this.tracked.push(resource);
    }
    return resource;
  }

  useShared<T extends { dispose: () => void }>(key: string, factory: () => T): T {
    if (this.disposed) {
      throw new Error(`Cannot call useShared("${key}") on disposed SceneScope "${this.sceneId}".`);
    }
    const existing = this.sharedKeys.get(key);
    if (existing) {
      return existing as T;
    }
    const resource = this.shared.acquire(key, factory);
    this.sharedKeys.set(key, resource);
    return resource;
  }

  onDispose(fn: () => void): void {
    if (this.disposed) {
      fn();
      return;
    }
    this.cleanups.push(fn);
  }

  dispose(): number {
    if (this.disposed) return 0;
    this.disposed = true;
    this.controller.abort();

    let errors = 0;
    while (this.cleanups.length > 0) {
      const fn = this.cleanups.pop()!;
      try {
        fn();
      } catch {
        errors += 1;
      }
    }

    while (this.tracked.length > 0) {
      const res = this.tracked.pop()!;
      try {
        res.dispose();
      } catch {
        errors += 1;
      }
    }

    for (const key of this.sharedKeys.keys()) {
      try {
        this.shared.release(key);
      } catch {
        errors += 1;
      }
    }
    this.sharedKeys.clear();
    return errors;
  }
}
