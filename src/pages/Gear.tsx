import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { findGear, type GearAnswer } from '../lib/ai/gear';
import { PEDALS } from '../lib/fx/pedals';
import { RIGS } from '../lib/fx/presets';
import { catalogKind, CHECKED, deals, guessPlace, KIND_ICON, KIND_LABEL, pedalOf, PLACES, usd, type Item } from '../lib/gear/shop';
import catalog from '../lib/gear/catalog.json';
import { pedalPictures } from '../lib/gl/stage';
import { loadBoard } from '../lib/store/board';
import { useSettings } from '../lib/store/settings';
import { navigate } from '../router';

const IDEAS = ['Fuzz under $50', 'First audio interface for guitar', 'Cheaper than a Boss CE-2 chorus', 'Quiet practice amp with headphones'];
const BUDGETS = [0, 50, 100, 200];
let kept: { ask: string; answer: GearAnswer } | null = null; // survives a trip to another page

export function Gear() {
  const s = useSettings();
  const [kind, setKind] = useState(() => catalogKind(/[?&]kind=(\w+)/.exec(location.hash)?.[1] ?? '') ?? '');
  const [max, setMax] = useState(0);
  const [place, setPlace] = useState(() => { try { return localStorage.getItem('riffscan.place') ?? guessPlace(); } catch { return guessPlace(); } });
  const [text, setText] = useState(kept?.ask ?? '');
  const [asked, setAsked] = useState(kept);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [local, setLocal] = useState(''); // words the built-in list is filtered by
  const [pics, setPics] = useState<Record<string, string>>({});
  const stop = useRef<AbortController | null>(null);
  const shops = PLACES.find((p) => p.id === place) ?? PLACES[0];

  useEffect(() => {
    let live = true;
    pedalPictures().then((x) => live && setPics(x));
    return () => { live = false; stop.current?.abort(); };
  }, []);

  const kinds = Object.keys(KIND_LABEL);
  const list = useMemo(() => deals({ kind, max, text: local }), [kind, max, local]);
  const shown = list.length || !local ? list : deals({ kind, max });

  const search = async (ask = text.trim()) => {
    if (!ask) return;
    setText(ask);
    setLocal(ask);
    if (kind && !deals({ kind, text: ask }).length) setKind(''); // the question is about something else
    setErr('');
    if (!s.groqKey) return;
    stop.current?.abort();
    const ctl = (stop.current = new AbortController());
    setBusy(true);
    try {
      const answer = await findGear(ask, { max, place: place === 'any' ? '' : shops.name, kind: kind && deals({ kind, text: ask }).length ? KIND_LABEL[kind] : '' }, s, ctl.signal);
      kept = { ask, answer };
      setAsked(kept);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setErr((e as Error).message);
    }
    if (stop.current === ctl) { setBusy(false); stop.current = null; }
  };
  const Shops = ({ name }: { name: string }) => (
    <span className="shops">{shops.shops.map(([n, url]) => <a key={n} href={url(name)} target="_blank" rel="noreferrer" aria-label={`Search ${n} for ${name}`}>{n}<Icon name="arrowUpRight" size={14} /></a>)}</span>
  );
  const pic = (i: Item) => {
    const p = pedalOf(i.kind);
    return p && pics[p] ? <img src={pics[p]} alt="" width={56} height={71} /> : <span className="gear-ico" style={p ? { background: PEDALS[p].color, color: PEDALS[p].ink } : { background: 'var(--card-hi)' }}><Icon name={KIND_ICON[i.kind] ?? 'knobs'} size={24} /></span>;
  };

  return (
    <>
      <header className="page-head">
        <div>
          <h1 className="page-title">Gear finder</h1>
          <p className="page-sub">Find pedals, amps and recording gear, and what to buy instead when it costs too much.</p>
        </div>
      </header>

      <form className="gear-search" role="search" onSubmit={(e) => { e.preventDefault(); search(); }}>
        <Icon name="aiSearch" size={22} />
        <label htmlFor="gear-q" className="sr-only">What are you looking for?</label>
        <input id="gear-q" value={text} onChange={(e) => { setText(e.target.value); if (!e.target.value) setLocal(''); }} placeholder="Describe a sound, a pedal or a budget" autoComplete="off" />
        {busy ? <button type="button" className="pill lg" onClick={() => { stop.current?.abort(); setBusy(false); }}><Icon name="stop" /> Stop</button> : <button type="submit" className="pill accent lg" disabled={!text.trim()}>Search</button>}
      </form>
      <div className="row ideas">{IDEAS.map((x) => <button key={x} type="button" className="chip" onClick={() => search(x)}>{x}</button>)}</div>

      {!s.groqKey && local && (
        <div className="callout row" style={{ gap: 14, flexWrap: 'wrap', maxWidth: 860, marginBottom: 20 }}>
          <Icon name="ai" size={22} />
          <span style={{ flex: '1 1 300px' }}>These matches come from the built-in list. To search the whole web with AI, add a free Groq key in Settings.</span>
          <a className="pill light" href="#/settings">Open Settings</a>
        </div>
      )}
      {busy && <p className="note" role="status" style={{ margin: '0 0 20px' }}>Searching the web for current products and prices. This can take up to a minute.</p>}
      {err && <p className="error" role="alert" style={{ marginBottom: 20 }}>{err}</p>}
      {asked && !busy && (
        <section className="ai-answer" aria-label="Search results" aria-live="polite">
          <p style={{ fontSize: 17, margin: '0 0 14px' }}>{asked.answer.summary}</p>
          {asked.answer.picks.map((p, i) => (
            <div className="ai-pick" key={i}>
              <span className="muted">{i + 1}</span>
              <div className="stack" style={{ gap: 5, minWidth: 0 }}>
                <h3>{p.name}</h3>
                <span className="note">{p.why}{p.insteadOf && ` A cheaper option than ${p.insteadOf}.`}</span>
                <span className="row" style={{ gap: 14, flexWrap: 'wrap' }}>{p.url && <span className="shops"><a href={p.url} target="_blank" rel="noopener noreferrer nofollow">{new URL(p.url).hostname.replace(/^www\./, '')}<Icon name="arrowUpRight" size={14} /></a></span>}<Shops name={p.name} /></span>
              </div>
              <span className="p">{p.price}</span>
            </div>
          ))}
          <p className="note" style={{ marginTop: 14 }}>Found by AI on the web. Check the price and the model on the shop's page before you buy.</p>
        </section>
      )}

      <section aria-labelledby="deals-t">
        <div className="gear-head">
          <h2 className="card-title" id="deals-t" style={{ fontSize: 22 }}>Same sound for less</h2>
          <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
            <select className="input" aria-label="Type of gear" style={{ width: 'auto' }} value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All gear</option>{kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select>
            <div className="seg" role="group" aria-label="Budget">{BUDGETS.map((b) => <button key={b} type="button" aria-pressed={max === b} onClick={() => setMax(b)}>{b ? `Up to $${b}` : 'Any price'}</button>)}</div>
            <select className="input" aria-label="Where you shop" style={{ width: 'auto' }} value={place} onChange={(e) => { setPlace(e.target.value); try { localStorage.setItem('riffscan.place', e.target.value); } catch { /* storage unavailable */ } }}>{PLACES.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          </div>
        </div>
        <p className="note" style={{ margin: '0 0 16px', maxWidth: '75ch' }}>
          {local && list.length > 0 && <>Showing matches for “{local}”. <button type="button" className="link" onClick={() => { setLocal(''); setText(''); }}>Show everything</button> </>}
          {local && !list.length && <>Nothing in the built-in list matches “{local}”, so here is everything. </>}
          Prices are approximate, in US dollars, checked in {CHECKED}. They change often and shipping is extra.
        </p>
        <div className="gear-list">
          {shown.map(({ item, cheaper }) => (
            <article className="gear" key={item.id}>
              <div className="gear-top">
                {pic(item)}
                <div style={{ minWidth: 0 }}><span className="note">{KIND_LABEL[item.kind]}</span><h3>{item.brand} {item.name}</h3></div>
                <span className="price">{usd(item.usd)}</span>
              </div>
              <p className="note" style={{ margin: 0 }}>{item.good}. <a href={item.src} target="_blank" rel="noreferrer">Price source</a></p>
              <Shops name={`${item.brand} ${item.name}`} />
              {cheaper.map((c) => (
                <div className="alt" key={c.id}>
                  <strong style={{ fontWeight: 500 }}>{c.brand} {c.name}</strong><span>{usd(c.usd)}</span>
                  <span className="note" style={{ fontSize: 13 }}>{c.good}. <a href={c.src} target="_blank" rel="noreferrer">Source</a></span><span className="save">−{Math.round((1 - c.usd / item.usd) * 100)}%</span>
                  <Shops name={`${c.brand} ${c.name}`} />
                </div>
              ))}
            </article>
          ))}
        </div>
        {!shown.length && <p className="empty">Nothing at this price. Try a higher budget or another type.</p>}
      </section>

      <section aria-labelledby="rigs-t" style={{ marginTop: 40 }}>
        <h2 className="card-title" id="rigs-t" style={{ fontSize: 22 }}>What musicians use</h2>
        <p className="note" style={{ margin: '6px 0 6px', maxWidth: '75ch' }}>From interviews and published gear guides. Where the exact pedal order isn't documented, the note says so.</p>
        <div className="rigs">
          {RIGS.map((r) => (
            <article className="rig" key={r.id}>
              <h3 style={{ fontSize: 17, fontWeight: 500 }}>{r.name} <span className="muted" style={{ fontWeight: 400 }}>{r.sub}</span></h3>
              <div className="flow"><Icon name="guitar" size={16} />{r.kinds.map((k, i) => <span key={i} className="row" style={{ gap: 6 }}><Icon name="arrowRight" size={14} />{pics[k] && <img src={pics[k]} alt="" width={30} height={38} />}{PEDALS[k].name}</span>)}<Icon name="arrowRight" size={14} /><Icon name="speaker" size={16} /> Amp</div>
              <p className="note" style={{ margin: 0 }}>{catalog.rigs.find((x) => x.id === r.id)!.gear.join(', ')}. {r.note}</p>
              <div className="row" style={{ gap: 10 }}>
                <button type="button" className="pill" onClick={() => { loadBoard(r.make(), r.name); navigate('#/pedals'); }}><Icon name="knobs" /> Try on my pedalboard</button>
                <a className="pill ghost" href={r.src} target="_blank" rel="noreferrer">Source <Icon name="arrowUpRight" size={16} /></a>
              </div>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
