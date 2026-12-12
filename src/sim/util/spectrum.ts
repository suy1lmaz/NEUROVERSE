/**
 * Spectral analysis utilities: radix-2 FFT and Welch power spectral density.
 * Used to quantify oscillations (EEG-inspired bands) in model output.
 */

export function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/** In-place iterative radix-2 Cooley–Tukey FFT. re/im length must be a power of two. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

export interface PSD {
  freqs: Float64Array; // Hz
  power: Float64Array; // signal-units² / Hz
}

/**
 * Welch PSD estimate with Hann window and 50 % overlap.
 * @param x samples
 * @param fs sampling rate in Hz
 * @param segLen segment length (power of two)
 */
export function welch(x: ArrayLike<number>, fs: number, segLen = 1024): PSD {
  const n = x.length;
  const L = Math.min(nextPow2(Math.max(16, Math.min(segLen, n))), nextPow2(n) >> (n < segLen ? 1 : 0));
  const seg = Math.max(16, Math.min(L, n));
  const step = Math.max(1, Math.floor(seg / 2));
  const win = new Float64Array(seg);
  let wss = 0;
  for (let i = 0; i < seg; i++) {
    win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (seg - 1));
    wss += win[i] * win[i];
  }
  const nb = seg / 2 + 1;
  const acc = new Float64Array(nb);
  let segments = 0;
  const re = new Float64Array(seg);
  const im = new Float64Array(seg);
  for (let start = 0; start + seg <= n; start += step) {
    let mean = 0;
    for (let i = 0; i < seg; i++) mean += x[start + i];
    mean /= seg;
    for (let i = 0; i < seg; i++) {
      re[i] = (x[start + i] - mean) * win[i];
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k < nb; k++) {
      let p = (re[k] * re[k] + im[k] * im[k]) / (fs * wss);
      if (k > 0 && k < seg / 2) p *= 2; // one-sided
      acc[k] += p;
    }
    segments++;
  }
  const freqs = new Float64Array(nb);
  for (let k = 0; k < nb; k++) {
    freqs[k] = (k * fs) / seg;
    acc[k] = segments ? acc[k] / segments : 0;
  }
  return { freqs, power: acc };
}

export const EEG_BANDS = [
  { id: 'delta', label: 'δ delta', lo: 0.5, hi: 4 },
  { id: 'theta', label: 'θ theta', lo: 4, hi: 8 },
  { id: 'alpha', label: 'α alpha', lo: 8, hi: 13 },
  { id: 'beta', label: 'β beta', lo: 13, hi: 30 },
  { id: 'gamma', label: 'γ gamma', lo: 30, hi: 80 },
] as const;

export function bandPower(psd: PSD, lo: number, hi: number): number {
  let p = 0;
  const df = psd.freqs.length > 1 ? psd.freqs[1] - psd.freqs[0] : 1;
  for (let k = 0; k < psd.freqs.length; k++) {
    const f = psd.freqs[k];
    if (f >= lo && f < hi) p += psd.power[k] * df;
  }
  return p;
}

export function peakFrequency(psd: PSD, lo = 0.5, hi = 100): number {
  let best = 0;
  let bf = 0;
  for (let k = 0; k < psd.freqs.length; k++) {
    const f = psd.freqs[k];
    if (f < lo || f > hi) continue;
    if (psd.power[k] > best) {
      best = psd.power[k];
      bf = f;
    }
  }
  return bf;
}
