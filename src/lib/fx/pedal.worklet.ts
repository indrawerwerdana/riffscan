// Runs the pedals in dsp.ts on the audio thread.
import { CORES, type Core, type CoreKind } from './dsp';

declare const registerProcessor: (name: string, ctor: unknown) => void;
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

class PedalCore extends AudioWorkletProcessor {
  private core: Core;
  private alive = true;
  constructor(o: { processorOptions: { kind: CoreKind; v: Record<string, number> } }) {
    super();
    this.core = new CORES[o.processorOptions.kind](sampleRate);
    this.core.set(o.processorOptions.v);
    this.port.onmessage = (e: MessageEvent<Record<string, number> | null>) => {
      if (e.data) this.core.set(e.data);
      else this.alive = false;
    };
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    const [l, r] = outputs[0], x = inputs[0];
    if (x?.[0]) {
      l.set(x[0]);
      r.set(x[1] ?? x[0]);
    } // otherwise the outputs start out silent
    this.core.run(l, r);
    return this.alive;
  }
}
registerProcessor('riffscan-pedal', PedalCore);
