// Microphone input for the tuner. The page creates the audio context inside the click, because phones
// and Safari keep a context silent when it is made later.
import { TunerEar, type Heard } from '../dsp/ear';
import micWorklet from './mic.worklet.ts?worker&url';

export interface TunerMic {
  ear: TunerEar;
  label: string;
  stop: () => void;
}

export async function openTunerMic(ctx: AudioContext, a4: number, deviceId: string, near: () => number[], on: (h: Heard) => void, onLost: () => void): Promise<TunerMic> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) },
  });
  try {
    await ctx.resume();
    await ctx.audioWorklet.addModule(micWorklet);
    const src = ctx.createMediaStreamSource(stream);
    const tap = new AudioWorkletNode(ctx, 'riffscan-mic', { numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
    const mute = ctx.createGain();
    mute.gain.value = 0;
    const ear = new TunerEar(ctx.sampleRate / 2, a4);
    tap.port.onmessage = (e: MessageEvent<{ x: Float32Array }>) => on(ear.push(e.data.x, near()));
    src.connect(tap).connect(mute).connect(ctx.destination); // must reach the output or it is not pulled
    const [track] = stream.getAudioTracks();
    track.addEventListener('ended', onLost);
    return {
      ear,
      label: track.label,
      stop: () => {
        track.removeEventListener('ended', onLost);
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
