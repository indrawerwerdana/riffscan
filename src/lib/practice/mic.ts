// Opens the microphone on the player's own audio clock, so played notes line up with the song.
import micWorklet from '../audio/mic.worklet.ts?worker&url';
import { NoteListener, type PlayedNote, type Reading } from './listen';

export interface Mic {
  stop: () => void;
}

const loaded = new WeakSet<AudioContext>();

export async function openMic(ctx: AudioContext, a4: number, on: { reading?: (r: Reading) => void; note?: (n: PlayedNote) => void; attack?: (t: number) => void }): Promise<Mic> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  try {
    if (ctx.state === 'suspended') await ctx.resume();
    if (!loaded.has(ctx)) {
      await ctx.audioWorklet.addModule(micWorklet);
      loaded.add(ctx);
    }
    const src = ctx.createMediaStreamSource(stream);
    const tap = new AudioWorkletNode(ctx, 'riffscan-mic', { numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
    const mute = ctx.createGain();
    mute.gain.value = 0;
    const ear = new NoteListener(ctx.sampleRate / 2, a4);
    ear.onAttack = on.attack;
    tap.port.onmessage = (e: MessageEvent<{ t: number; x: Float32Array }>) => {
      const { reading, notes } = ear.push(e.data.x, e.data.t);
      on.reading?.(reading);
      notes.forEach((n) => on.note?.(n));
    };
    src.connect(tap).connect(mute).connect(ctx.destination); // must reach the output or it is not pulled
    return {
      stop: () => {
        tap.port.onmessage = null;
        src.disconnect();
        tap.disconnect();
        mute.disconnect();
        stream.getTracks().forEach((t) => t.stop());
      },
    };
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    throw e;
  }
}

export const micError = (e: any): string =>
  e?.name === 'NotAllowedError'
    ? 'Microphone access was denied. Allow it in your browser, then try again.'
    : e?.name === 'NotFoundError'
      ? 'No microphone was found.'
      : String(e?.message ?? e);
