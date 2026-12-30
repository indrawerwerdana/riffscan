// The built-in gear list, and links that search real shops.
import { kindOf } from '../fx/presets';
import { PEDALS, type Kind } from '../fx/pedals';
import type { IconName } from '../../components/Icon';
import catalog from './catalog.json';

export interface Item {
  id: string;
  brand: string;
  name: string;
  kind: string;
  usd: number;
  good: string;
  src: string;
  like: string[];
}
export const ITEMS = catalog.items as Item[];
export const CHECKED = new Date(`${catalog.checked}-15`).toLocaleDateString('en', { month: 'long', year: 'numeric' });

export const KIND_LABEL: Record<string, string> = {
  ...Object.fromEntries([...new Set(ITEMS.map((i) => i.kind))].map((k) => [k, kindOf(k) ? PEDALS[kindOf(k)!].name : k])),
  multi: 'Multi-effects', interface: 'Audio interface', mic: 'Microphone', headphones: 'Headphones', amp: 'Amp',
};
export const KIND_ICON: Record<string, IconName> = { multi: 'grid', interface: 'plug', mic: 'mic', headphones: 'headphones', amp: 'speaker' };
export const pedalOf = (kind: string): Kind | undefined => kindOf(kind);
export const catalogKind = (k: string) => ITEMS.find((i) => kindOf(i.kind) === k)?.kind;

export interface Deal {
  item: Item;
  cheaper: Item[]; // similar, for less, cheapest first
}
/** Well-known gear next to similar gear that costs less. */
export function deals({ kind = '', max = 0, text = '' }): Deal[] {
  const words = text.toLowerCase().match(/[a-z0-9-]{3,}/g)?.filter((w) => !['for', 'the', 'and', 'under', 'cheap', 'cheaper', 'than', 'pedal', 'guitar', 'with', 'like', 'best', 'find', 'first'].includes(w)) ?? [];
  const cap = max || +(/(?:under|below|less than|max)\s*\$?\s*(\d+)/i.exec(text)?.[1] ?? 0);
  const hit = (i: Item) => !words.length || words.some((w) => `${i.brand} ${i.name} ${i.kind} ${KIND_LABEL[i.kind]} ${i.good}`.toLowerCase().includes(w));
  return ITEMS.filter((i) => !i.like.length && (!kind || i.kind === kind))
    .map((item) => ({ item, cheaper: ITEMS.filter((x) => x.like.includes(item.id) && x.usd < item.usd && (!cap || x.usd <= cap)).sort((a, b) => a.usd - b.usd) }))
    .filter((d) => (hit(d.item) || d.cheaper.some(hit)) && (!cap || d.item.usd <= cap || d.cheaper.length));
}
export const usd = (v: number) => `$${v < 100 && v % 1 ? v.toFixed(2) : Math.round(v)}`;

type Shop = [string, (q: string) => string];
const q = encodeURIComponent;
const REVERB: Shop = ['Reverb', (x) => `https://reverb.com/marketplace?query=${q(x)}`];
const THOMANN: Shop = ['Thomann', (x) => `https://www.thomann.de/intl/search.html?sw=${q(x)}`];
const SWEETWATER: Shop = ['Sweetwater', (x) => `https://www.sweetwater.com/store/search?s=${q(x)}`];
export const PLACES: { id: string; name: string; shops: Shop[] }[] = [
  { id: 'any', name: 'Worldwide', shops: [REVERB, THOMANN] },
  { id: 'id', name: 'Indonesia', shops: [['Tokopedia', (x) => `https://www.tokopedia.com/search?q=${q(x)}`], ['Shopee', (x) => `https://shopee.co.id/search?keyword=${q(x)}`], REVERB] },
  { id: 'us', name: 'United States', shops: [SWEETWATER, REVERB] },
  { id: 'eu', name: 'Europe and UK', shops: [THOMANN, REVERB] },
];
/** A first guess from the device's time zone. It stays on the device and can be changed. */
export function guessPlace(): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  return /Jakarta|Pontianak|Makassar|Jayapura/.test(tz) ? 'id' : /^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Detroit|Anchorage)|^Pacific\/Honolulu/.test(tz) ? 'us' : tz.startsWith('Europe/') ? 'eu' : 'any';
}
