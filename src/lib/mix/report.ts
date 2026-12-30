// One deep listen per song: mix, stems and guitar tone. Kept in its own store so song records stay small.
import { createStore, del, get, set } from 'idb-keyval';
import { useEffect, useState } from 'react';
import { decodeBlob } from '../audio/decode';
import { getAudio, getSong, getStems } from '../store/library';
import type { ToneRead } from '../tone/analyze';
import { STEM_NAMES, type StemName } from '../types';
import type { MixRead, TrackRead } from './analyze';
import type { ReadTask } from './worker';

export const REPORT_VERSION = 1;
export interface Report {
  version: number;
  stemsAt: number | null; // which separation this was read from
  mix: MixRead;
  stems?: Record<StemName, TrackRead>;
  tone: ToneRead;
  toneFrom: 'guitar' | 'mix';
  fine: Record<string, Float32Array>;
}

const store = createStore('riffscan-reports', 'reports');
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const getReport = (id: string) => get<Report>(id, store);
export async function deleteReport(id: string) {
  await del(id, store);
  emit();
}
export const isCurrent = (r: Report | undefined, stemsAt: number | null) => !!r && r.version === REPORT_VERSION && r.stemsAt === stemsAt;

export function useReport(id: string): Report | null | undefined {
  const [r, setR] = useState<Report | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    const load = () => getReport(id).then((x) => alive && setR(x ?? null)).catch(() => alive && setR(null));
    load();
    listeners.add(load);
    return () => {
      alive = false;
      listeners.delete(load);
    };
  }, [id]);
  return r;
}

type Answer = { fine: Float32Array; mix?: MixRead; track?: TrackRead; tone?: ToneRead; error?: string };

export async function makeReport(id: string, onProgress: (p: number, label: string) => void) {
  const song = await getSong(id);
  const blob = await getAudio(id);
  if (!song || !blob) throw new Error('The audio for this song is missing.');
  const { beats, sections } = song.analysis;
  const beat = beats.length > 1 ? (beats[beats.length - 1] - beats[0]) / (beats.length - 1) : 0.5;
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const ask = async (b: Blob, want: ReadTask['want']): Promise<Answer> => {
    const buf = await decodeBlob(b);
    const L = buf.getChannelData(0).slice();
    const R = buf.numberOfChannels > 1 ? buf.getChannelData(1).slice() : null;
    return new Promise((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<Answer>) => (e.data.error ? reject(new Error(e.data.error)) : resolve(e.data));
      worker.onerror = (e) => reject(new Error(e.message || 'Listening failed'));
      worker.postMessage({ L, R, sr: buf.sampleRate, want, beat, sections } satisfies ReadTask, R ? [L.buffer, R.buffer] : [L.buffer]);
    });
  };
  try {
    const parts = song.stems ? await getStems(id) : undefined;
    onProgress(0.05, 'Listening to the mix');
    const m = await ask(blob, parts ? ['mix'] : ['mix', 'tone']);
    const fine: Report['fine'] = { mix: m.fine };
    let tone = m.tone;
    let stems: Report['stems'];
    if (parts) {
      stems = {} as Record<StemName, TrackRead>;
      for (const [i, n] of STEM_NAMES.entries()) {
        onProgress(0.3 + i * 0.17, n === 'other' ? 'Listening to the guitar' : `Listening to the ${n}`);
        const r = await ask(parts[n], n === 'other' ? ['track', 'tone'] : ['track']);
        stems[n] = r.track!;
        fine[n] = r.fine;
        tone = r.tone ?? tone;
      }
    }
    const report: Report = { version: REPORT_VERSION, stemsAt: song.stems?.createdAt ?? null, mix: m.mix!, stems, tone: tone!, toneFrom: parts ? 'guitar' : 'mix', fine };
    await set(id, report, store);
    emit();
  } finally {
    worker.terminate();
  }
}
