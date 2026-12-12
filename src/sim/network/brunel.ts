import { RNG } from '../util/rng';

/**
 * Sparsely connected excitatory–inhibitory network of leaky integrate-and-fire neurons.
 *
 * MODEL STATUS: established computational model — Brunel (2000), J Comput Neurosci 8:183.
 * "Dynamics of sparsely connected networks of excitatory and inhibitory spiking neurons".
 *
 *   τ dV/dt = −V + R I(t),   R I = τ Σ_j J_j Σ_k δ(t − t_j^k − D)
 *   V ≥ θ → spike, V ← Vr, refractory τ_rp
 *   Each neuron receives C_E = εN_E excitatory and C_I = εN_I inhibitory recurrent inputs
 *   (fixed in-degree), plus C_E external Poisson inputs at rate ν_ext.
 *
 * V is measured relative to rest (0 mV ≙ resting potential), as in the paper.
 * The network here is scaled down (N_E = 4000 vs 10 000, C_E = 400 vs 1000) with J scaled
 * up so that J·C_E = 100 mV matches the paper — mean input is preserved, fluctuations are
 * ~1.6× larger. Verified to reproduce the SR / AI / SI-fast (~180 Hz) / SI-slow signatures.
 *
 * The 'spatial' topology (distance-dependent Gaussian connection probability on a torus)
 * is an extension beyond Brunel (2000), to allow travelling waves.
 */

export type Topology = 'random' | 'spatial';

export interface NetworkParams {
  NE: number;
  epsilon: number;
  J: number; // mV, EPSP amplitude
  g: number; // relative strength of inhibition
  nuExtHz: number; // external Poisson rate per external synapse
  theta: number; // mV
  Vr: number; // mV
  tauM: number; // ms
  tauRef: number; // ms
  delay: number; // ms
  topology: Topology;
  sigmaSpace: number; // spatial kernel width (fraction of sheet)
  seed: number;
}

export const NET_DEFAULTS: NetworkParams = {
  NE: 4000,
  epsilon: 0.1,
  J: 0.25,
  g: 5,
  nuExtHz: 20,
  theta: 20,
  Vr: 10,
  tauM: 20,
  tauRef: 2,
  delay: 1.5,
  topology: 'random',
  sigmaSpace: 0.08,
  seed: 1,
};

/** ν_thr = θ / (J C_E τ): external rate that alone brings mean input to threshold (Hz). */
export function nuThreshold(p: Pick<NetworkParams, 'theta' | 'J' | 'NE' | 'epsilon' | 'tauM'>): number {
  const CE = Math.round(p.epsilon * p.NE);
  return (p.theta / (p.J * CE * p.tauM)) * 1000;
}

/**
 * Diffusion (mean-field) approximation of the recurrent + external input, Brunel (2000) eqs. 4–5,
 * using measured population rates (Hz):
 *   μ  = J τ [C_E (ν_ext + ν_E) − g C_I ν_I]
 *   σ² = J² τ [C_E (ν_ext + ν_E) + g² C_I ν_I]
 */
export function meanFieldInput(p: Pick<NetworkParams, 'J' | 'g' | 'nuExtHz' | 'tauM'>, CE: number, CI: number, nuEHz: number, nuIHz: number) {
  const k = p.tauM * 1e-3; // rates in Hz × τ in s
  const mu = p.J * k * (CE * (p.nuExtHz + nuEHz) - p.g * CI * nuIHz);
  const sigma = Math.sqrt(p.J * p.J * k * (CE * (p.nuExtHz + nuEHz) + p.g * p.g * CI * nuIHz));
  return { mu, sigma };
}

/**
 * Stationary membrane-potential density of an LIF neuron driven by white noise (μ, σ),
 * Brunel (2000) eq. 11:
 *   P(V) = (2ν₀τ/σ) e^{−(V−μ)²/σ²} ∫_{(V−μ)/σ}^{(θ−μ)/σ} Θ(u − (V_r−μ)/σ) e^{u²} du
 * Valid for the asynchronous stationary state only. Returns density in 1/mV at each V.
 */
export function stationaryDensity(o: { mu: number; sigma: number; theta: number; Vr: number; nu0Hz: number; tauM: number }, V: ArrayLike<number>): Float64Array {
  const out = new Float64Array(V.length);
  const { mu, sigma, theta, Vr } = o;
  if (!(sigma > 0)) return out;
  const yt = (theta - mu) / sigma;
  const yr = (Vr - mu) / sigma;
  const pref = (2 * o.nu0Hz * 1e-3 * o.tauM) / sigma;
  for (let k = 0; k < V.length; k++) {
    const x = (V[k] - mu) / sigma;
    const lo = Math.max(x, yr);
    if (lo >= yt) continue;
    // ∫_lo^yt exp(u² − x²) du, Simpson's rule (exponents combined for stability)
    const n = 120;
    const h = (yt - lo) / n;
    let s = 0;
    for (let i = 0; i <= n; i++) {
      const u = lo + i * h;
      const w = i === 0 || i === n ? 1 : i % 2 ? 4 : 2;
      s += w * Math.exp(u * u - x * x);
    }
    out[k] = pref * (s * h) / 3;
  }
  return out;
}

export interface NetworkPreset {
  id: string;
  label: string;
  regime: string;
  g: number;
  eta: number;
  description: string;
}

/** Brunel (2000) Fig. 8 parameter points (with D = 1.5 ms). */
export const NETWORK_PRESETS: NetworkPreset[] = [
  {
    id: 'SR',
    label: 'Synchronous regular',
    regime: 'SR',
    g: 3,
    eta: 2,
    description: 'Excitation dominates (g < 4): neurons fire regularly and nearly in lock-step at high rates.',
  },
  {
    id: 'AI',
    label: 'Asynchronous irregular',
    regime: 'AI',
    g: 5,
    eta: 2,
    description:
      'Inhibition-dominated balanced state: each neuron fires irregularly (CV≈1), population activity is nearly flat. Thought to resemble awake cortex.',
  },
  {
    id: 'SIfast',
    label: 'Synchronous irregular — fast',
    regime: 'SI (fast)',
    g: 6,
    eta: 4,
    description:
      'Strong inhibition and strong drive: fast population oscillation (≈ 180 Hz in the paper) while individual neurons fire sparsely and irregularly.',
  },
  {
    id: 'SIslow',
    label: 'Synchronous irregular — slow',
    regime: 'SI (slow)',
    g: 4.5,
    eta: 0.9,
    description: 'Weak external drive: slow collective oscillation with irregular single-neuron firing.',
  },
];

export class BrunelNetwork {
  p: NetworkParams;
  readonly N: number;
  readonly NE: number;
  readonly NI: number;
  readonly CE: number;
  readonly CI: number;
  readonly px: Float32Array;
  readonly py: Float32Array;
  readonly pz: Float32Array;
  /** CSR out-adjacency */
  readonly outStart: Int32Array;
  readonly outTarget: Int32Array;
  readonly wRel: Float32Array;
  readonly inDegree: Uint16Array;
  readonly outScale: Float32Array;
  readonly silenced: Uint8Array;
  readonly stimDrive: Float32Array; // mV/ms extra drive
  readonly stimUntil: Float32Array;

  V: Float32Array;
  refUntil: Float32Array;
  lastSpike: Float32Array;
  rateEMA: Float32Array; // Hz
  spikeCount: Uint32Array;
  isiMean: Float32Array;
  isiSq: Float32Array;
  t = 0;
  dt = 0.1;
  private step_ = 0;
  private bufLen: number;
  private buf: Float32Array;
  private rng: RNG;

  /** recorded spikes in a rolling window, for raster plots */
  spikeT: number[] = [];
  spikeId: number[] = [];
  /** population rates sampled every 1 ms */
  rateE: number[] = [];
  rateI: number[] = [];
  rateT: number[] = [];
  meanV: number[] = [];
  private binE = 0;
  private binI = 0;
  private binVsum = 0;
  private binSteps = 0;
  /** voltage samples of a fixed subset, for the synchrony index */
  readonly sampleIds: Int32Array;
  sampleV: Float32Array[] = [];
  selected = -1;
  selectedV: number[] = [];
  selectedT: number[] = [];
  readonly windowMs = 1000;

  constructor(params: Partial<NetworkParams> = {}) {
    this.p = { ...NET_DEFAULTS, ...params };
    const p = this.p;
    this.rng = new RNG(p.seed);
    this.NE = p.NE;
    this.NI = Math.round(p.NE / 4);
    this.N = this.NE + this.NI;
    this.CE = Math.max(1, Math.round(p.epsilon * this.NE));
    this.CI = Math.max(1, Math.round(p.epsilon * this.NI));
    const N = this.N;

    // positions: a thin cortical sheet (x,z ∈ [0,1)), y = depth jitter
    this.px = new Float32Array(N);
    this.py = new Float32Array(N);
    this.pz = new Float32Array(N);
    const side = Math.ceil(Math.sqrt(this.NE));
    for (let i = 0; i < N; i++) {
      if (i < this.NE) {
        this.px[i] = ((i % side) + 0.5 + 0.3 * (this.rng.uniform() - 0.5)) / side;
        this.pz[i] = (Math.floor(i / side) + 0.5 + 0.3 * (this.rng.uniform() - 0.5)) / side;
      } else {
        this.px[i] = this.rng.uniform();
        this.pz[i] = this.rng.uniform();
      }
      this.py[i] = this.rng.uniform();
    }
    if (this.NE % side !== 0 || side * side !== this.NE) {
      // squash z to the occupied rows so the sheet is filled
      const rows = Math.ceil(this.NE / side);
      for (let i = 0; i < this.NE; i++) this.pz[i] = (this.pz[i] * side) / rows;
    }

    // fixed in-degree connectivity → build in-lists, then transpose to CSR out-lists
    const pre = new Int32Array(N * (this.CE + this.CI));
    const pickSpatial = this.p.topology === 'spatial' ? this.buildSpatialPicker() : null;
    for (let j = 0; j < N; j++) {
      const base = j * (this.CE + this.CI);
      for (let k = 0; k < this.CE; k++) {
        let i = pickSpatial ? pickSpatial(j, true) : this.rng.int(this.NE);
        if (i === j) i = (i + 1) % this.NE;
        pre[base + k] = i;
      }
      for (let k = 0; k < this.CI; k++) {
        let i = pickSpatial ? pickSpatial(j, false) : this.NE + this.rng.int(this.NI);
        if (i === j) i = this.NE + ((i - this.NE + 1) % this.NI);
        pre[base + this.CE + k] = i;
      }
    }
    const counts = new Int32Array(N);
    for (let s = 0; s < pre.length; s++) counts[pre[s]]++;
    this.outStart = new Int32Array(N + 1);
    for (let i = 0; i < N; i++) this.outStart[i + 1] = this.outStart[i] + counts[i];
    this.outTarget = new Int32Array(pre.length);
    const fill = this.outStart.slice(0, N);
    const K = this.CE + this.CI;
    for (let j = 0; j < N; j++) for (let k = 0; k < K; k++) {
      const i = pre[j * K + k];
      this.outTarget[fill[i]++] = j;
    }
    this.wRel = new Float32Array(pre.length).fill(1);
    this.inDegree = new Uint16Array(N).fill(K);
    this.outScale = new Float32Array(N).fill(1);
    this.silenced = new Uint8Array(N);
    this.stimDrive = new Float32Array(N);
    this.stimUntil = new Float32Array(N);

    this.V = new Float32Array(N);
    for (let i = 0; i < N; i++) this.V[i] = this.rng.uniform() * p.theta * 0.9;
    this.refUntil = new Float32Array(N);
    this.lastSpike = new Float32Array(N).fill(-1e9);
    this.rateEMA = new Float32Array(N);
    this.spikeCount = new Uint32Array(N);
    this.isiMean = new Float32Array(N);
    this.isiSq = new Float32Array(N);

    this.bufLen = Math.round(p.delay / this.dt) + 2;
    this.buf = new Float32Array(this.bufLen * N);

    const ns = Math.min(200, this.NE);
    this.sampleIds = new Int32Array(ns);
    for (let k = 0; k < ns; k++) this.sampleIds[k] = Math.floor((k * this.NE) / ns);
  }

  private buildSpatialPicker() {
    const G = 32;
    const cellsE: number[][] = Array.from({ length: G * G }, () => []);
    const cellsI: number[][] = Array.from({ length: G * G }, () => []);
    for (let i = 0; i < this.N; i++) {
      const cx = Math.min(G - 1, Math.floor(this.px[i] * G));
      const cz = Math.min(G - 1, Math.floor(this.pz[i] * G));
      (i < this.NE ? cellsE : cellsI)[cz * G + cx].push(i);
    }
    const sigma = this.p.sigmaSpace;
    return (j: number, exc: boolean): number => {
      const cells = exc ? cellsE : cellsI;
      for (let attempt = 0; attempt < 20; attempt++) {
        let x = this.px[j] + sigma * this.rng.gauss();
        let z = this.pz[j] + sigma * this.rng.gauss();
        x = ((x % 1) + 1) % 1;
        z = ((z % 1) + 1) % 1;
        const c = cells[Math.min(G - 1, Math.floor(z * G)) * G + Math.min(G - 1, Math.floor(x * G))];
        if (c.length) return c[this.rng.int(c.length)];
      }
      return exc ? this.rng.int(this.NE) : this.NE + this.rng.int(this.NI);
    };
  }

  private cdfLambda = -1;
  private cdf = new Float64Array(0);
  private poissonTable(lambda: number): Float64Array {
    if (lambda === this.cdfLambda) return this.cdf;
    const kMax = Math.max(8, Math.ceil(lambda + 8 * Math.sqrt(lambda) + 4));
    const cdf = new Float64Array(kMax + 1);
    let pk = Math.exp(-lambda);
    let acc = 0;
    for (let k = 0; k <= kMax; k++) {
      acc += pk;
      cdf[k] = acc;
      pk *= lambda / (k + 1);
    }
    cdf[kMax] = 1;
    this.cdf = cdf;
    this.cdfLambda = lambda;
    return cdf;
  }

  get nuThrHz(): number {
    return nuThreshold(this.p);
  }

  get eta(): number {
    return this.p.nuExtHz / this.nuThrHz;
  }

  /** Inject a depolarising drive (mV/ms) into neurons within `radius` of neuron i, for durMs. */
  stimulate(i: number, durMs = 50, drive = 2, radius = 0) {
    for (let j = 0; j < this.N; j++) {
      if (j !== i) {
        if (radius <= 0) continue;
        let dx = Math.abs(this.px[j] - this.px[i]);
        let dz = Math.abs(this.pz[j] - this.pz[i]);
        dx = Math.min(dx, 1 - dx);
        dz = Math.min(dz, 1 - dz);
        if (dx * dx + dz * dz > radius * radius) continue;
      }
      this.stimDrive[j] = drive;
      this.stimUntil[j] = this.t + durMs;
    }
  }

  select(i: number) {
    this.selected = i;
    this.selectedV = [];
    this.selectedT = [];
  }

  step() {
    const { N, NE, p, dt, V, buf } = this;
    const decay = Math.exp(-dt / p.tauM);
    const slot = this.step_ % this.bufLen;
    const off = slot * N;
    const cdf = this.poissonTable(this.CE * p.nuExtHz * 1e-3 * dt);
    const rng = this.rng;
    const t = this.t;
    const deliverSlot = ((this.step_ + Math.round(p.delay / dt)) % this.bufLen) * N;
    const Jinh = -p.g * p.J;
    let spE = 0;
    let spI = 0;
    let vSum = 0;
    for (let j = 0; j < N; j++) {
      const input = buf[off + j];
      buf[off + j] = 0;
      if (this.silenced[j]) {
        V[j] = 0;
        continue;
      }
      if (t < this.refUntil[j]) continue;
      // external Poisson input: inverse-CDF sampling from a cached table
      const u = rng.uniform();
      let k = 0;
      while (k < cdf.length - 1 && u > cdf[k]) k++;
      let v = V[j] * decay + input + p.J * k;
      if (this.stimUntil[j] > t) v += this.stimDrive[j] * dt;
      if (v >= p.theta) {
        v = p.Vr;
        this.refUntil[j] = t + p.tauRef;
        // ISI statistics (exponential moving averages)
        const isi = t - this.lastSpike[j];
        if (this.lastSpike[j] > -1e8) {
          this.isiMean[j] += 0.1 * (isi - this.isiMean[j]);
          this.isiSq[j] += 0.1 * (isi * isi - this.isiSq[j]);
        }
        this.lastSpike[j] = t;
        this.spikeCount[j]++;
        this.rateEMA[j] += 1000 / 500; // impulse of EMA with τ = 500 ms
        this.spikeT.push(t);
        this.spikeId.push(j);
        if (j < NE) spE++;
        else spI++;
        const w = (j < NE ? p.J : Jinh) * this.outScale[j];
        for (let s = this.outStart[j], e = this.outStart[j + 1]; s < e; s++) {
          buf[deliverSlot + this.outTarget[s]] += w * this.wRel[s];
        }
      }
      V[j] = v;
      if (j < NE) vSum += v;
    }
    this.binE += spE;
    this.binI += spI;
    this.binVsum += vSum / NE;
    this.binSteps++;
    this.step_++;
    this.t = t + dt;

    if (this.selected >= 0) {
      const sv = this.t - this.lastSpike[this.selected] < dt * 1.5 ? p.theta + 20 : V[this.selected];
      this.selectedV.push(sv);
      this.selectedT.push(this.t);
    }

    // 1 ms bins
    if (this.binSteps * dt >= 1 - 1e-9) {
      const binS = this.binSteps * dt * 1e-3;
      this.rateE.push(this.binE / (NE * binS));
      this.rateI.push(this.binI / (this.NI * binS));
      this.rateT.push(this.t);
      this.meanV.push(this.binVsum / this.binSteps);
      const sv = new Float32Array(this.sampleIds.length);
      for (let k = 0; k < sv.length; k++) sv[k] = V[this.sampleIds[k]];
      this.sampleV.push(sv);
      this.binE = this.binI = this.binVsum = this.binSteps = 0;
      const ema = Math.exp(-1 / 500);
      for (let j = 0; j < N; j++) this.rateEMA[j] *= ema;
      this.trim();
    }
  }

  private trim() {
    const tMin = this.t - this.windowMs;
    let k = 0;
    while (k < this.spikeT.length && this.spikeT[k] < tMin) k++;
    if (k > 0) {
      this.spikeT.splice(0, k);
      this.spikeId.splice(0, k);
    }
    const maxBins = 2048;
    if (this.rateT.length > maxBins) {
      const d = this.rateT.length - maxBins;
      this.rateE.splice(0, d);
      this.rateI.splice(0, d);
      this.rateT.splice(0, d);
      this.meanV.splice(0, d);
    }
    if (this.sampleV.length > 500) this.sampleV.splice(0, this.sampleV.length - 500);
    const maxSel = Math.round(this.windowMs / this.dt);
    if (this.selectedV.length > maxSel) {
      const d = this.selectedV.length - maxSel;
      this.selectedV.splice(0, d);
      this.selectedT.splice(0, d);
    }
  }

  /**
   * Golomb–Hansel synchrony measure χ ∈ [0,1]:
   * χ² = Var_t(mean_i V_i) / mean_i Var_t(V_i)   (≈0 asynchronous, →1 fully synchronous)
   */
  synchrony(): number {
    const S = this.sampleV;
    if (S.length < 50) return 0;
    const n = S[0].length;
    const T = S.length;
    const mean = new Float64Array(n);
    const sq = new Float64Array(n);
    let pm = 0;
    let pm2 = 0;
    for (let t = 0; t < T; t++) {
      let m = 0;
      const row = S[t];
      for (let i = 0; i < n; i++) {
        mean[i] += row[i];
        sq[i] += row[i] * row[i];
        m += row[i];
      }
      m /= n;
      pm += m;
      pm2 += m * m;
    }
    let indVar = 0;
    for (let i = 0; i < n; i++) {
      const mu = mean[i] / T;
      indVar += sq[i] / T - mu * mu;
    }
    indVar /= n;
    const popVar = pm2 / T - (pm / T) ** 2;
    return indVar > 0 ? Math.sqrt(Math.max(0, Math.min(1, popVar / indVar))) : 0;
  }

  /** Mean coefficient of variation of inter-spike intervals across active E neurons. */
  meanCV(): number {
    let s = 0;
    let c = 0;
    for (let i = 0; i < this.NE; i++) {
      const m = this.isiMean[i];
      if (m <= 0 || this.spikeCount[i] < 3) continue;
      const v = this.isiSq[i] - m * m;
      s += Math.sqrt(Math.max(0, v)) / m;
      c++;
    }
    return c ? s / c : 0;
  }

  meanRate(windowMs = 200): { E: number; I: number } {
    const n = Math.min(windowMs, this.rateE.length);
    if (!n) return { E: 0, I: 0 };
    let e = 0;
    let ii = 0;
    for (let k = this.rateE.length - n; k < this.rateE.length; k++) {
      e += this.rateE[k];
      ii += this.rateI[k];
    }
    return { E: e / n, I: ii / n };
  }

  /** Incoming and outgoing partners of neuron i. */
  partners(i: number): { pre: number[]; post: number[] } {
    const post = Array.from(this.outTarget.subarray(this.outStart[i], this.outStart[i + 1]));
    const pre: number[] = [];
    for (let k = 0; k < this.N && pre.length < this.CE + this.CI; k++) {
      for (let s = this.outStart[k], e = this.outStart[k + 1]; s < e; s++) if (this.outTarget[s] === i) {
        pre.push(k);
        break;
      }
    }
    return { pre, post };
  }

  /** Coarse-grained connectivity: mean effective weight from block a → block b (bins×bins). */
  connectivityMatrix(bins = 40): Float32Array {
    const M = new Float32Array(bins * bins);
    const cnt = new Float32Array(bins * bins);
    const blockOf = (i: number) => {
      // E neurons fill the first 80 % of bins, I neurons the rest — keeps the E/I structure visible
      const bE = Math.round(bins * 0.8);
      return i < this.NE ? Math.floor((i * bE) / this.NE) : bE + Math.floor(((i - this.NE) * (bins - bE)) / this.NI);
    };
    for (let i = 0; i < this.N; i++) {
      const a = blockOf(i);
      const w = (i < this.NE ? this.p.J : -this.p.g * this.p.J) * this.outScale[i];
      for (let s = this.outStart[i], e = this.outStart[i + 1]; s < e; s++) {
        const b = blockOf(this.outTarget[s]);
        M[a * bins + b] += w * this.wRel[s];
        cnt[a * bins + b] += 1;
      }
    }
    // normalise to "summed weight per target neuron" so sparse blocks compare fairly
    const sizes = new Float32Array(bins);
    for (let i = 0; i < this.N; i++) sizes[blockOf(i)]++;
    for (let a = 0; a < bins; a++) for (let b = 0; b < bins; b++) if (sizes[b] > 0) M[a * bins + b] /= sizes[b];
    return M;
  }
}
