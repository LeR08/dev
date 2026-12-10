/**
 * UI-05 undo/redo. The document is immutable, so history is a list of
 * snapshots (structural sharing keeps it cheap). Unlimited within a session.
 */
export interface HistoryEntry<T> {
  state: T;
  label: string;
  /** Consecutive edits with the same merge key (typing in one field) form one undo step. */
  mergeKey?: string;
  at: number;
}

export class History<T> {
  private past: HistoryEntry<T>[] = [];
  private future: HistoryEntry<T>[] = [];
  private current: HistoryEntry<T>;
  private readonly listeners = new Set<() => void>();

  constructor(
    initial: T,
    private readonly mergeWindowMs = 1500,
    private readonly clock: () => number = () => Date.now(),
  ) {
    this.current = { state: initial, label: "Open", at: clock() };
  }

  get state(): T {
    return this.current.state;
  }
  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }
  get undoLabel(): string | null {
    return this.canUndo ? this.current.label : null;
  }
  get redoLabel(): string | null {
    return this.future.at(-1)?.label ?? null;
  }

  /** Record a new state. Returns false when nothing changed. */
  push(state: T, label: string, mergeKey?: string): boolean {
    if (Object.is(state, this.current.state)) return false;
    const now = this.clock();
    const merge =
      mergeKey !== undefined &&
      this.current.mergeKey === mergeKey &&
      now - this.current.at < this.mergeWindowMs &&
      this.past.length > 0;
    if (!merge) this.past.push(this.current);
    this.current = { state, label, mergeKey, at: now };
    this.future = [];
    this.emit();
    return true;
  }

  undo(): T | null {
    const prev = this.past.pop();
    if (!prev) return null;
    this.future.push(this.current);
    this.current = { ...prev, mergeKey: undefined };
    this.emit();
    return this.current.state;
  }

  redo(): T | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(this.current);
    this.current = { ...next, mergeKey: undefined };
    this.emit();
    return this.current.state;
  }

  /** Forget history (after opening a file). */
  reset(state: T, label = "Open"): void {
    this.past = [];
    this.future = [];
    this.current = { state, label, at: this.clock() };
    this.emit();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const l of this.listeners) l();
  }
}
