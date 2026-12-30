// Taps the microphone: halves the sample rate and posts time-stamped chunks to the page.
import { Halver, CHUNK } from '../practice/listen';

declare const registerProcessor: (name: string, ctor: unknown) => void;
declare const currentTime: number;
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

class MicTap extends AudioWorkletProcessor {
  private half = new Halver();
  private buf = new Float32Array(CHUNK);
  private n = 0;
  process(inputs: Float32Array[][]) {
    const x = inputs[0]?.[0];
    if (!x) return true;
    this.half.push(x, (v) => {
      this.buf[this.n++] = v;
      if (this.n === CHUNK) {
        this.port.postMessage({ t: currentTime + x.length / sampleRate, x: this.buf });
        this.buf = new Float32Array(CHUNK);
        this.n = 0;
      }
    });
    return true;
  }
}
registerProcessor('riffscan-mic', MicTap);
