// Average power per frequency band, and a plain FFT shared by the mix and tone readers.

const turns = new Map<number, [Float64Array, Float64Array]>();
/** cos and sin for one butterfly size, worked out once. */
function turn(len: number) {
  let t = turns.get(len);
  if (!t) {
    const h = len >> 1;
    t = [Float64Array.from({ length: h }, (_, k) => Math.cos((2 * Math.PI * k) / len)), Float64Array.from({ length: h }, (_, k) => Math.sin((2 * Math.PI * k) / len))];
    turns.set(len, t);
  }
  return t;
}

export function fft(re: Float64Array, im: Float64Array, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, dir = inverse ? 1 : -1;
    const [cs, sn] = turn(len);
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < h; k++) {
        const a = i + k, b = a + h;
        const w = dir * sn[k];
        const xr = re[b] * cs[k] - im[b] * w, xi = re[b] * w + im[b] * cs[k];
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
      }
    }
  }
}

/** Mean power in each third-octave band. Both channels at once: left in the real part, right in the imaginary. */
export function fftPower(L: Float32Array, R: Float32Array, sr: number, centers: number[]): number[] {
  const N = 8192;
  const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const acc = new Float64Array(N / 2 + 1);
  const re = new Float64Array(N), im = new Float64Array(N);
  // At most about 700 windows, spread over the song.
  const hop = Math.max(N / 2, Math.floor((L.length - N) / 700));
  for (let s = 0; s + N <= Math.max(N, L.length); s += hop) {
    for (let i = 0; i < N; i++) {
      re[i] = (L[s + i] ?? 0) * win[i];
      im[i] = (R[s + i] ?? 0) * win[i];
    }
    fft(re, im);
    for (let k = 1; k <= N / 2; k++) {
      const j = (N - k) % N;
      acc[k] += (re[k] * re[k] + im[k] * im[k] + re[j] * re[j] + im[j] * im[j]) / 2;
    }
  }
  const w = sr / N;
  return centers.map((f) => {
    const lo = f / Math.pow(2, 1 / 6) / w, hi = f * Math.pow(2, 1 / 6) / w;
    let p = 0;
    for (let k = Math.max(1, Math.floor(lo)); k <= Math.min(N / 2, Math.ceil(hi)); k++) {
      const cover = Math.max(0, Math.min(hi, k + 0.5) - Math.max(lo, k - 0.5));
      p += acc[k] * cover;
    }
    return p;
  });
}
