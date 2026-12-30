// Audio-thread wrapper around PitchShifter.
import { PitchShifter } from '../dsp/pitchshift';

declare const registerProcessor: (name: string, ctor: unknown) => void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

class PitchProcessor extends AudioWorkletProcessor {
  private shifter = new PitchShifter();
  private silent = new Float32Array(128);
  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<{ ratio: number; reset?: boolean }>) => {
      if (e.data.reset) this.shifter = new PitchShifter();
      this.shifter.setRatio(e.data.ratio);
    };
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    const i = inputs[0];
    const o = outputs[0];
    const l = i?.[0] ?? this.silent;
    this.shifter.process(l, i?.[1] ?? l, o[0], o[1] ?? new Float32Array(128));
    return true;
  }
}
registerProcessor('riffscan-pitch', PitchProcessor);
