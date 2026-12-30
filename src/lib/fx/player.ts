// Plays something through the pedalboard: a demo riff, the guitar from a scanned song, or a real guitar.
import { decodeBlob } from '../audio/decode';
import { getStems } from '../store/library';
import type { PedalState } from './pedals';
import { loadRack, Rack } from './rack';
import { renderRiff, type RiffId } from './riffs';

export type Source = { kind: 'riff'; id: RiffId } | { kind: 'song'; id: string } | { kind: 'live' };

/** The 24 seconds with the most guitar in them. */
function busiest(b: AudioBuffer, seconds = 24): [number, number] {
  if (b.duration <= seconds) return [0, b.duration];
  const x = b.getChannelData(0), step = b.sampleRate, e: number[] = [];
  for (let i = 0; i + step <= x.length; i += step) {
    let s = 0;
    for (let k = i; k < i + step; k += 8) s += x[k] * x[k];
    e.push(s);
  }
  let best = 0, at = 0, sum = 0;
  e.forEach((v, i) => {
    sum += v - (i >= seconds ? e[i - seconds] : 0);
    if (i >= seconds - 1 && sum > best) { best = sum; at = i - seconds + 1; }
  });
  return [at, at + seconds];
}

export class BoardPlayer {
  private ctx: AudioContext | null = null;
  private rack: Rack | null = null;
  private master: GainNode | null = null;
  private stopSource: (() => void) | null = null;
  private run = 0;
  private board: { chain: PedalState[]; amp: boolean } = { chain: [], amp: true };
  private vol = 0.8;
  onEnd: (why: string) => void = () => {};

  /** Must be called from a click, or phones keep the sound off. */
  async play(src: Source) {
    const me = ++this.run;
    const AC: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = (this.ctx ??= new AC({ latencyHint: 'interactive' }));
    ctx.resume().catch(() => {});
    this.stopSource?.();
    this.stopSource = null;
    await loadRack(ctx);
    if (me !== this.run) return;
    if (!this.rack) {
      this.rack = new Rack(ctx);
      this.master = ctx.createGain();
      this.master.gain.value = this.vol;
      const cap = ctx.createDynamicsCompressor(); // stops sudden jumps in level from hurting ears
      cap.threshold.value = -5;
      cap.knee.value = 3;
      cap.ratio.value = 20;
      cap.attack.value = 0.001;
      cap.release.value = 0.08;
      this.rack.output.connect(this.master).connect(cap).connect(ctx.destination);
    }
    this.rack.update(this.board.chain, this.board.amp);
    const into = this.rack.input;

    if (src.kind === 'live') {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const [track] = stream.getAudioTracks();
      if (me !== this.run) return track.stop();
      const node = ctx.createMediaStreamSource(stream), mono = ctx.createGain();
      mono.channelCount = 1;
      mono.channelCountMode = 'explicit';
      mono.gain.value = 1.6;
      node.connect(mono).connect(into);
      const gone = () => { this.stop(); this.onEnd('Your guitar input was disconnected.'); };
      track.addEventListener('ended', gone);
      this.stopSource = () => { track.removeEventListener('ended', gone); node.disconnect(); mono.disconnect(); stream.getTracks().forEach((t) => t.stop()); };
      return;
    }
    let buf: AudioBuffer, from = 0, to = 0;
    if (src.kind === 'riff') {
      const x = renderRiff(src.id, ctx.sampleRate);
      buf = ctx.createBuffer(1, x.length, ctx.sampleRate);
      buf.copyToChannel(x, 0);
      to = buf.duration;
    } else {
      const stems = await getStems(src.id);
      if (!stems) throw new Error('This song has no separate guitar track yet. Split it on the song page first.');
      buf = await decodeBlob(stems.other);
      [from, to] = busiest(buf);
    }
    if (me !== this.run) return;
    const node = ctx.createBufferSource(), g = ctx.createGain();
    node.buffer = buf;
    node.loop = true;
    node.loopStart = from;
    node.loopEnd = to;
    node.connect(g).connect(into);
    node.start(0, from);
    this.stopSource = () => {
      g.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
      node.stop(ctx.currentTime + 0.08);
      setTimeout(() => g.disconnect(), 200);
    };
  }
  /** Stops what is being played. Echoes and reverb ring out by themselves. */
  stop() {
    this.run++;
    this.stopSource?.();
    this.stopSource = null;
  }
  update(chain: PedalState[], amp: boolean) {
    this.board = { chain, amp };
    this.rack?.update(chain, amp);
  }
  volume(v: number) {
    this.vol = v;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.01);
  }
  /** Time between picking a string and hearing it, in milliseconds. */
  get delay() {
    return this.ctx ? Math.round(((this.ctx.baseLatency || 0) * 2 + (this.ctx.outputLatency || 0)) * 1000) : 0;
  }
  end() {
    this.stop();
    this.rack?.end();
    this.ctx?.close().catch(() => {});
    this.ctx = this.rack = this.master = null;
  }
}
