// Finds music gear on the web with an open model that can search. Uses the user's own Groq key.
import type { Settings } from '../store/settings';

const MODEL = 'openai/gpt-oss-120b'; // the web search tool only works with this family
export interface Pick {
  name: string;
  price: string;
  why: string;
  url?: string;
  insteadOf?: string;
}
export interface GearAnswer {
  summary: string;
  picks: Pick[];
}

const clean = (x: unknown, max: number) => (typeof x === 'string' || typeof x === 'number' ? String(x).replace(/【[^】]*】/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const link = (x: unknown) => {
  try {
    const u = new URL(String(x));
    return u.protocol === 'https:' ? u.href : undefined;
  } catch {
    return undefined;
  }
};
/** Reads the model's reply. It is asked for JSON but can wrap it in words, or skip it. */
export function parseGear(text: string): GearAnswer {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a >= 0 && b > a) {
    try {
      const j = JSON.parse(text.slice(a, b + 1).replace(/【[^】]*】/g, '').replace(/,\s*([}\]])/g, '$1'));
      const picks = (Array.isArray(j.picks) ? j.picks : []).map((p: any) => ({ name: clean(p?.name, 90), price: clean(p?.price, 30), why: clean(p?.why, 260), url: link(p?.url), insteadOf: clean(p?.insteadOf, 90) || undefined })).filter((p: Pick) => p.name).slice(0, 6);
      if (picks.length || j.summary) return { summary: clean(j.summary, 500), picks };
    } catch {
      /* not valid JSON: show the words instead */
    }
  }
  return { summary: clean(text.replace(/[*#`{}[\]"]/g, ' '), 900), picks: [] };
}

export async function findGear(ask: string, o: { max: number; place: string; kind: string }, s: Settings, signal: AbortSignal): Promise<GearAnswer> {
  const system =
    'You help musicians buy gear. Search the web for current products and prices, then answer. Prefer good, affordable gear over famous expensive gear. ' +
    'When you suggest something cheaper than a well-known product, name that product in "insteadOf". Only use prices you saw on a page; if you saw none, write "check price". Never invent links. ' +
    'Reply with JSON only: {"summary":"two short plain sentences","picks":[{"name":"","price":"with currency","why":"one short sentence","url":"page you saw it on","insteadOf":""}]}. Give 3 to 5 picks, cheapest first. Use simple English.';
  const user = [`I am looking for: ${ask}`, o.kind && `Type of gear: ${o.kind}`, o.max && `Budget: up to ${o.max} US dollars`, o.place && `Shops that sell in: ${o.place}`].filter(Boolean).join('\n');
  let r: Response;
  try {
    r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      signal,
      headers: { Authorization: `Bearer ${s.groqKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, temperature: 0.3, max_completion_tokens: 2500, reasoning_effort: 'low', tool_choice: 'required', tools: [{ type: 'browser_search' }], messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new Error("Couldn't reach the search service. Check your connection and try again.");
  }
  if (!r.ok) {
    const wait = Math.ceil(+(r.headers.get('retry-after') ?? 0));
    if (r.status === 401) throw new Error('Groq did not accept your key. Check it in Settings.');
    if (r.status === 429) throw new Error(wait > 120 ? 'You have used up the free searches for now. Try again later today.' : `Too many searches at once. Try again in ${wait || 60} seconds.`);
    if (r.status === 413) throw new Error('That search found more than the free plan can read. Try a shorter or more specific question.');
    throw new Error(`The search service had a problem (${r.status}). Try again in a moment.`);
  }
  const text = (await r.json())?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('The search came back empty. Try asking in a different way.');
  return parseGear(text);
}
