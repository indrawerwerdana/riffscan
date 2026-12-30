import { useEffect, useRef, useState } from 'react';
import { Board3D, type Board3DHandle } from '../components/Board3D';
import { Icon } from '../components/Icon';
import { makePedal, ORDER, orderNotes, PEDALS, stepOf, type Kind, type Knob, type PedalState } from '../lib/fx/pedals';
import { BoardPlayer, type Source } from '../lib/fx/player';
import { RIGS, STARTERS, type Preset } from '../lib/fx/presets';
import { RIFFS } from '../lib/fx/riffs';
import { pedalPictures } from '../lib/gl/stage';
import { micError } from '../lib/practice/mic';
import { lastReplaced, setBoard, useBoard } from '../lib/store/board';
import { useLibrary } from '../lib/store/library';

const MAX = 14;

export function Pedals() {
  const board = useBoard();
  const songs = (useLibrary() ?? []).filter((s) => s.stems);
  const [sel, setSel] = useState<string | null>(board.chain[0]?.uid ?? null);
  const [src, setSrc] = useState('riff:arpeggio');
  const [state, setState] = useState<'off' | 'loading' | 'on'>('off');
  const [err, setErr] = useState('');
  const [vol, setVol] = useState(0.8);
  const [askPhones, setAskPhones] = useState(false);
  const [undo, setUndo] = useState(lastReplaced);
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const [pics, setPics] = useState<Record<string, string>>({});
  const player = useRef<BoardPlayer | null>(null);
  const view = useRef<Board3DHandle>(null);
  const { chain } = board;
  const at = chain.findIndex((p) => p.uid === sel);
  const cur = chain[at] ?? null;

  useEffect(() => {
    const p = new BoardPlayer();
    p.onEnd = (why) => { setState('off'); setErr(why); };
    player.current = p;
    let live = true;
    pedalPictures().then((x) => live && setPics(x));
    return () => { live = false; p.end(); player.current = null; };
  }, []);
  useEffect(() => player.current?.update(chain, board.amp), [chain, board.amp]);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 9000);
    return () => clearTimeout(t);
  }, [undo]);

  const patch = (uid: string, f: (p: PedalState) => PedalState) => setBoard({ chain: chain.map((p) => (p.uid === uid ? f(p) : p)) });
  const knob = (uid: string, id: string, v: number) => patch(uid, (p) => ({ ...p, v: { ...p.v, [id]: v } }));
  const toggle = (uid: string) => patch(uid, (p) => ({ ...p, on: !p.on }));
  const move = (from: number, to: number) => {
    if (to < 0 || to >= chain.length || from === to) return;
    const next = [...chain];
    next.splice(to, 0, ...next.splice(from, 1));
    setBoard({ chain: next });
  };
  const swap = (next: PedalState[], text: string) => {
    setUndo({ board, text });
    setBoard({ chain: next });
    setSel(next[0]?.uid ?? null);
  };
  const remove = (uid: string) => {
    const i = chain.findIndex((p) => p.uid === uid), next = chain.filter((p) => p.uid !== uid);
    setUndo({ board, text: `${PEDALS[chain[i].kind].name} removed` });
    setBoard({ chain: next });
    setSel(next[Math.min(i, next.length - 1)]?.uid ?? null);
  };
  const add = (kind: Kind) => {
    // Goes where players usually put it, not just at the end.
    const p = makePedal(kind), i = chain.findIndex((q) => ORDER.indexOf(q.kind) > ORDER.indexOf(kind));
    setBoard({ chain: i < 0 ? [...chain, p] : [...chain.slice(0, i), p, ...chain.slice(i)] });
    setSel(p.uid);
  };
  const load = (p: Preset) => swap(p.make(), `${p.name} loaded`);

  const play = async (what = src) => {
    setErr('');
    const [kind, id] = what.split(':');
    if (kind === 'live' && !askPhones) return setAskPhones(true);
    setAskPhones(false);
    setState('loading');
    try {
      await player.current!.play((kind === 'live' ? { kind } : { kind, id }) as Source);
      setState('on');
    } catch (e) {
      player.current?.stop();
      setState('off');
      setErr(kind === 'live' ? micError(e) : String((e as Error)?.message ?? e));
    }
  };
  const stop = () => { player.current?.stop(); setState('off'); };
  const choose = (v: string) => {
    setSrc(v);
    setAskPhones(false);
    if (state === 'off') return;
    if (v === 'live') { stop(); setAskPhones(true); } else play(v);
  };

  const notes = orderNotes(chain);
  const usual = [...chain].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));

  return (
    <>
      <header className="page-head">
        <div>
          <h1 className="page-title">Pedalboard</h1>
          <p className="page-sub">Build a chain, turn the knobs and hear it straight away.</p>
        </div>
      </header>
      <div className="board-page">
        <div className="stack" style={{ gap: 14, minWidth: 0 }}>
          <Board3D ref={view} chain={chain} selected={sel} onSelect={setSel} onKnob={knob} onToggle={toggle} />

          <div className="play-bar">
            <button type="button" className="round play" aria-label={state === 'off' ? 'Play through the pedals' : 'Stop'} onClick={() => (state === 'off' ? play() : stop())}>
              <Icon name={state === 'off' ? 'play' : 'stop'} size={22} />
            </button>
            <div className="field" style={{ flex: '1 1 200px' }}>
              <label htmlFor="board-src" className="sr-only">What to play</label>
              <select id="board-src" className="input" value={src} onChange={(e) => choose(e.target.value)}>
                <optgroup label="Demo guitar">{RIFFS.map((r) => <option key={r.id} value={`riff:${r.id}`}>{r.name}</option>)}</optgroup>
                {songs.length > 0 && <optgroup label="Guitar from your songs">{songs.map((s) => <option key={s.id} value={`song:${s.id}`}>{s.title}</option>)}</optgroup>}
                <optgroup label="Your own guitar"><option value="live">Guitar plugged in to this device</option></optgroup>
              </select>
            </div>
            <label className="row" style={{ gap: 10, flex: '0 1 180px' }}>
              <Icon name="volume" /><span className="sr-only">Volume</span>
              <input type="range" min={0} max={1} step={0.01} value={vol} style={{ flex: 1, minWidth: 60, ['--p' as any]: `${vol * 100}%` }} onChange={(e) => { setVol(+e.target.value); player.current?.volume(+e.target.value); }} />
            </label>
            {state === 'on' && src === 'live' && player.current && <span className="note">About {player.current.delay} ms delay</span>}
          </div>
          {askPhones && (
            <div className="callout row" role="alert" style={{ gap: 14, flexWrap: 'wrap' }}>
              <Icon name="headphones" size={22} />
              <span style={{ flex: '1 1 260px' }}>Put on headphones first. Through speakers, your guitar would feed back and could get very loud.</span>
              <button type="button" className="pill accent" onClick={() => play('live')}>I have headphones on</button>
            </div>
          )}
          {err && <p className="error" role="alert">{err}</p>}

          <div className="chain" role="list" aria-label="Signal chain, first to last">
            <span className="end"><Icon name="guitar" /> Guitar</span>
            {chain.map((p, i) => (
              <span key={p.uid} role="listitem" style={{ display: 'contents' }}>
                <span className="wire" aria-hidden="true" />
                <button type="button" draggable className={`chain-item ${p.uid === sel ? 'sel' : ''} ${p.on ? 'lit' : 'off'} ${drag?.over === i && drag.from !== i ? 'over' : ''}`} aria-current={p.uid === sel || undefined}
                  aria-label={`${i + 1}. ${PEDALS[p.kind].name}, ${p.on ? 'on' : 'off'}`} title="Drag to change the order"
                  onClick={() => setSel(p.uid)}
                  onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.uid); setDrag({ from: i, over: i }); }}
                  onDragOver={(e) => { if (!drag) return; e.preventDefault(); if (drag.over !== i) setDrag({ ...drag, over: i }); }}
                  onDrop={(e) => { e.preventDefault(); if (drag) move(drag.from, i); setDrag(null); }}
                  onDragEnd={() => setDrag(null)}>
                  <span className="drag"><Icon name="drag" size={16} /></span>
                  <span className="sw" style={{ background: PEDALS[p.kind].color }} />{PEDALS[p.kind].name}<span className="dot" />
                </button>
              </span>
            ))}
            <span className="wire" aria-hidden="true" />
            <span className="end"><Icon name="speaker" /> {board.amp ? 'Amp' : 'Direct'}</span>
          </div>
          {undo && <div className="callout row" role="status" style={{ gap: 12 }}><Icon name="check" /><span style={{ flex: 1 }}>{undo.text}</span><button type="button" className="pill ghost" onClick={() => { setBoard(undo.board); setSel(undo.board.chain[0]?.uid ?? null); setUndo(null); }}><Icon name="undo" /> Undo</button></div>}
          {notes.length > 0 && (
            <div className="callout stack" style={{ gap: 8 }}>
              {notes.map((n) => <p key={n} style={{ margin: 0 }}>{n}</p>)}
              {usual.some((p, i) => p !== chain[i]) && <button type="button" className="pill ghost" style={{ alignSelf: 'flex-start' }} onClick={() => swap(usual, 'Put in the usual order')}>Use the usual order</button>}
            </div>
          )}

        </div>
          <section className="board-add" aria-labelledby="add-t">
            <h2 className="card-title" id="add-t" style={{ margin: '14px 0 10px' }}>Add a pedal</h2>
            <div className="pedal-list">
              {ORDER.map((k) => (
                <button key={k} type="button" className="pedal-add" onClick={() => add(k)} disabled={chain.length >= MAX}>
                  {pics[k] ? <img src={pics[k]} alt="" width={48} height={61} /> : <span className="sw" style={{ background: PEDALS[k].color }} />}
                  <span><strong>{PEDALS[k].name}</strong><small>{PEDALS[k].group}</small></span>
                </button>
              ))}
            </div>
            {chain.length >= MAX && <p className="note">The board is full. Remove a pedal to add another.</p>}
          </section>

        <aside className="board-side stack" style={{ gap: 26 }}>
          {cur ? <PedalPanel key={cur.uid} p={cur} at={at} count={chain.length} onKnob={(id, v) => knob(cur.uid, id, v)} onToggle={() => { view.current?.press(cur.uid); toggle(cur.uid); }} onMove={(d) => move(at, at + d)} onRemove={() => remove(cur.uid)} /> : <p className="note">Pick a pedal to see its knobs.</p>}
          <div className="switch-row">
            <div><strong style={{ fontWeight: 500 }}>Amp and speaker</strong><p className="note" style={{ margin: '2px 0 0' }}>Turn off if you play into a real amp.</p></div>
            <button type="button" className="switch" role="switch" aria-checked={board.amp} aria-label="Amp and speaker" onClick={() => setBoard({ amp: !board.amp })}><span /></button>
          </div>
          <Presets title="Start from a sound" list={STARTERS} onPick={load} />
          <Presets title="Rigs behind famous songs" list={RIGS} onPick={load} note="Taken from interviews and gear guides. Knob positions are starting points, and the order is a best guess where the note says so." />
        </aside>
      </div>
    </>
  );
}

function PedalPanel({ p, at, count, onKnob, onToggle, onMove, onRemove }: { p: PedalState; at: number; count: number; onKnob: (id: string, v: number) => void; onToggle: () => void; onMove: (d: number) => void; onRemove: () => void }) {
  const def = PEDALS[p.kind];
  const row = (k: Knob) => k.steps ? (
    <div className="knob-row steps" key={k.id}>
      <span id={`${p.uid}-${k.id}`}>{k.label}</span>
      <div className="seg wide" role="group" aria-labelledby={`${p.uid}-${k.id}`}>
        {k.steps.map((t, i) => <button key={t} type="button" aria-pressed={stepOf(k.steps!, p.v[k.id]) === i} onClick={() => onKnob(k.id, i / (k.steps!.length - 1))}>{t}</button>)}
      </div>
    </div>
  ) : (
    <label className="knob-row" key={k.id}>
      <span>{p.kind === 'eq' && k.id !== 'level' ? `${k.label} Hz`.replace('k Hz', ' kHz') : k.label}</span>
      <input type="range" min={0} max={1} step={0.01} value={p.v[k.id]} aria-valuetext={k.show(p.v[k.id])} style={{ ['--p' as any]: `${p.v[k.id] * 100}%` }} onChange={(e) => onKnob(k.id, +e.target.value)} onDoubleClick={() => onKnob(k.id, k.def)} />
      <output>{k.show(p.v[k.id])}</output>
    </label>
  );
  return (
    <section className="stack" style={{ gap: 14 }} aria-label={`${def.name} controls`}>
      <div className="switch-row">
        <h2 className="card-title" style={{ fontSize: 20 }}>{def.name}</h2>
        <button type="button" className="switch" role="switch" aria-checked={p.on} aria-label={`${def.name} on or off`} onClick={onToggle}><span /></button>
      </div>
      <p className="note" style={{ margin: 0 }}>{def.about}</p>
      <div className="stack" style={{ gap: 6 }}>
        {def.knobs.filter((k) => !k.extra).map(row)}
      </div>
      {def.knobs.some((k) => k.extra) && (
        <div className="stack" style={{ gap: 6 }}>
          <h3 className="note" style={{ margin: 0 }}>Extra controls, not on the real pedal</h3>
          {def.knobs.filter((k) => k.extra).map(row)}
        </div>
      )}
      <p className="note" style={{ margin: 0 }}>Modelled on the {def.model}, {(def.size[0] / 10).toFixed(1)} × {(def.size[1] / 10).toFixed(1)} cm.</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="pill" disabled={at === 0} onClick={() => onMove(-1)}><Icon name="arrowLeft" /> Earlier</button>
        <button type="button" className="pill" disabled={at === count - 1} onClick={() => onMove(1)}>Later <Icon name="arrowRight" /></button>
        <a className="pill" href={`#/gear?kind=${p.kind}`}><Icon name="bag" /> Find one to buy</a>
        <button type="button" className="round" aria-label={`Remove ${def.name}`} title="Remove" onClick={onRemove}><Icon name="trash" /></button>
      </div>
    </section>
  );
}

function Presets({ title, list, note, onPick }: { title: string; list: Preset[]; note?: string; onPick: (p: Preset) => void }) {
  return (
    <section className="stack late" style={{ gap: 10 }}>
      <h2 className="card-title">{title}</h2>
      {note && <p className="note" style={{ margin: 0 }}>{note}</p>}
      <div className="presets">
        {list.map((r) => (
          <div className="preset" key={r.id}>
            <div className="switch-row"><span><strong style={{ fontWeight: 500 }}>{r.name}</strong>{r.src && <span className="note" style={{ display: 'block' }}>{r.sub}</span>}</span><button type="button" className="pill" onClick={() => onPick(r)} aria-label={`Load ${r.name}`}>Load</button></div>
            <span className="flow">{r.kinds.map((k, i) => <span key={i}>{i > 0 && '→ '}{PEDALS[k].name}</span>)}</span>
            <span className="note" style={{ fontSize: 13 }}>{r.note} {r.src && <a href={r.src} target="_blank" rel="noreferrer">Source</a>}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
