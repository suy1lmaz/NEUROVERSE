/** Fixed-capacity ring buffer of (t, values...) samples used for streaming traces. */
export class TraceBuffer {
  readonly capacity: number;
  readonly channels: number;
  readonly t: Float64Array;
  readonly data: Float32Array[];
  private head = 0;
  private count = 0;

  constructor(capacity: number, channels: number) {
    this.capacity = capacity;
    this.channels = channels;
    this.t = new Float64Array(capacity);
    this.data = Array.from({ length: channels }, () => new Float32Array(capacity));
  }

  push(t: number, ...values: number[]): void {
    this.t[this.head] = t;
    for (let c = 0; c < this.channels; c++) this.data[c][this.head] = values[c] ?? 0;
    this.head = (this.head + 1) % this.capacity;
    if (this.count < this.capacity) this.count++;
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
  }

  get length(): number {
    return this.count;
  }

  /** Index i in chronological order (0 = oldest). */
  idx(i: number): number {
    return (this.head - this.count + i + this.capacity) % this.capacity;
  }

  timeAt(i: number): number {
    return this.t[this.idx(i)];
  }

  valueAt(channel: number, i: number): number {
    return this.data[channel][this.idx(i)];
  }

  lastTime(): number {
    return this.count ? this.timeAt(this.count - 1) : 0;
  }

  /** Copy one channel in chronological order. */
  channel(c: number): Float32Array {
    const out = new Float32Array(this.count);
    for (let i = 0; i < this.count; i++) out[i] = this.valueAt(c, i);
    return out;
  }
}
