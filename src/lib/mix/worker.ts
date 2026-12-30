/// <reference lib="webworker" />
import { readTone } from '../tone/analyze';
import { readMix, readTrack } from './analyze';

export interface ReadTask {
  L: Float32Array;
  R: Float32Array | null; // null = mono
  sr: number;
  want: ('mix' | 'track' | 'tone')[];
  beat: number;
  sections: { start: number; end: number }[];
}

/** Loudest sample 50 times a second, as a share of the track's peak. */
function finePeaks(L: Float32Array, R: Float32Array, sr: number) {
  const hop = Math.round(sr / 50);
  const out = new Float32Array(Math.ceil(L.length / hop));
  let top = 1e-4;
  for (let i = 0; i < L.length; i++) {
    const v = Math.abs(L[i] + R[i]) / 2, k = (i / hop) | 0;
    if (v > out[k]) out[k] = v;
    if (v > top) top = v;
  }
  for (let k = 0; k < out.length; k++) out[k] /= top;
  return out;
}

self.onmessage = (e: MessageEvent<ReadTask>) => {
  try {
    const { L, sr, want, beat, sections } = e.data;
    const R = e.data.R ?? L;
    const track = want.includes('track') ? readTrack(L, R, sr) : undefined;
    if (track) delete (track as any).steps;
    postMessage({
      fine: finePeaks(L, R, sr),
      mix: want.includes('mix') ? readMix(L, R, sr) : undefined,
      track,
      tone: want.includes('tone') ? readTone(L, R, sr, beat, sections) : undefined,
    });
  } catch (err) {
    postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
};
