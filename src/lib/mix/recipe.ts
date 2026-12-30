// Turns the measurements into steps for recording, mixing and mastering something similar.
import { STEM_NAMES } from '../types';
import { BANDS, barelyThere, versusTarget } from './analyze';
import type { Report } from './report';

const f1 = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
const hz = (f: number) => (f < 1000 ? `${Math.round(f / 10) * 10} Hz` : `${(f / 1000).toFixed(1)} kHz`);
const and = (x: string[]) => (x.length > 1 ? `${x.slice(0, -1).join(', ')} and ${x[x.length - 1]}` : (x[0] ?? ''));
const NAME = { vocals: 'vocals', drums: 'drums', bass: 'bass', other: 'guitar and keys' };
const all = (x: (keyof typeof NAME)[]) => and(x.flatMap((n) => NAME[n].split(' and ')));

export function recipe(r: Report): { title: string; text: string }[] {
  const out: { title: string; text: string }[] = [];
  const m = r.mix, t = r.tone, s = r.stems;
  const there = s ? STEM_NAMES.filter((n) => !barelyThere(s, n)) : [];

  // Recording
  const rec: string[] = [];
  if (there.includes('other') || !s) {
    rec.push(t.width > 0.35 ? 'Record the main guitar part twice, as two real takes, and pan one left and one right. That gives the width heard here.' : 'One good guitar take is enough here: the part sits in one place.');
    rec.push(t.drive > 0.45 ? 'With this much drive, put a dynamic microphone close to the speaker, or plug in through an amp simulator, and use a little less gain than feels right.' : 'The tone is fairly clean, so new strings and careful picking matter more than pedals.');
  }
  if (there.includes('vocals')) rec.push(`Sing about a hand's width from the microphone with a pop filter, and keep peaks near −10 dB.`);
  out.push({ title: 'Record it', text: rec.join(' ') || 'Record each part on its own track, with peaks near −10 dB so nothing clips.' });

  // Balance
  if (s && there.length > 1) {
    const order = [...there].sort((a, b) => s[b].lufs - s[a].lufs);
    out.push({ title: 'Set the levels first', text: `Start with the ${NAME[order[0]]}, the loudest part. Then bring in ${order.slice(1).map((n) => `the ${NAME[n]} about ${Math.max(0, s[order[0]].lufs - s[n].lufs).toFixed(0)} dB lower`).join(', ')}. Get this right with faders before you add any effect.` });
    const wide = there.filter((n) => s[n].width >= 0.35), mid = there.filter((n) => s[n].width < 0.12);
    out.push({ title: 'Place each part', text: `${mid.length ? `Keep the ${all(mid)} in the centre. ` : ''}${wide.length ? `Spread the ${all(wide)} to the sides. ` : 'Nothing is spread very far here. '}${m.lowWidth < 0.12 ? 'The low end below 120 Hz is mono, which keeps it solid on any speaker.' : 'The low end is a little wide here. Making it mono below 120 Hz would be safer.'}` });
    const cut = there.filter((n) => n !== 'bass' && n !== 'drums');
    out.push({ title: 'Give each part its own range', text: `${there.map((n) => `The ${NAME[n]} live mostly between ${hz(s[n].main[0])} and ${hz(s[n].main[1])}`).join('. ').replace('The bass live', 'The bass lives')}. ${cut.length ? `Cut the lows below about 100 Hz on the ${all(cut)} so the kick and bass have space.` : ''}` });
    const flat = there.filter((n) => s[n].crest < 13);
    out.push({ title: 'Control the dynamics', text: flat.length ? `The ${all(flat)} ${flat.join() === 'bass' ? 'sounds' : 'sound'} compressed. Try a 4:1 ratio with 3 to 6 dB of reduction, and let the first hit through with a 10 to 30 ms attack.` : 'The parts keep their natural punch. Use light compression only, around 2:1 with 2 to 3 dB of reduction.' });
  } else {
    out.push({ title: 'Place each part', text: `${m.width > 0.35 ? 'This mix is wide: pan doubled guitars and keys to the sides, and keep kick, snare, bass and lead vocal in the centre.' : 'This mix is narrow and direct: keep most parts near the centre and use small pan moves.'} ${m.lowWidth < 0.12 ? 'Its low end is mono, which keeps it solid.' : 'Its low end is a little wide. Mono below 120 Hz would be safer.'}` });
  }

  // Space
  const sp: string[] = [];
  if (t.delay) sp.push(`Add an echo of ${t.delay.ms} ms on the guitar`);
  if (t.reverb && (s || t.reverb.seconds <= 3)) sp.push(`${sp.length ? 'and a' : 'Add a'} reverb of about ${t.reverb.seconds} seconds`);
  out.push({ title: 'Add space', text: sp.length ? `${sp.join(' ')}. Put ${sp.length > 1 ? 'them' : 'it'} on a send so you can turn ${sp.length > 1 ? 'them' : 'it'} up and down against the dry sound, and cut the reverb's lows below 200 Hz.` : 'It is quite dry. A short room reverb, turned up until you just notice it and then down a touch, is enough.' });

  // Tone balance
  const d = versusTarget(m.bands);
  const zone = (a: number, b: number) => { const v = d.filter((_, i) => BANDS[i] >= a && BANDS[i] <= b); return v.reduce((x, y) => x + y, 0) / v.length; };
  const zones: [string, number][] = [['low bass', zone(40, 100)], ['low mids', zone(180, 450)], ['upper mids', zone(1500, 4000)], ['top end', zone(7000, 14000)]];
  const odd = zones.filter(([, v]) => Math.abs(v) > 2.5).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1])).slice(0, 2);
  out.push({ title: 'Shape the whole mix', text: odd.length ? `Compared with a typical release, this one has ${odd.map(([n, v]) => `${v > 0 ? 'more' : 'less'} ${n} (${v > 0 ? '+' : ''}${f1(v)} dB)`).join(' and ')}. Use a wide, gentle EQ on the mix if you want that colour, or go the other way to even it out.` : 'The tone balance is close to a typical release. Compare yours with it at the same volume, and fix problems on single tracks before the whole mix.' });

  // Master
  out.push({ title: 'Master it', text: `This one measures ${f1(m.lufs)} LUFS with peaks at ${f1(m.peak)} dBTP${m.clipped > 20 ? ', and some peaks are flattened from pushing it hard' : ''}. For your own release, set a limiter to a −1 dBTP ceiling and aim between −14 and −9 LUFS. Streaming services turn down anything louder than about −14, so stop as soon as it loses punch.` });
  return out;
}
