import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { PEDALS, snap, stepOf, type PedalState } from '../lib/fx/pedals';
import { Stage, type Hit } from '../lib/gl/stage';
import { Icon } from './Icon';

export interface Board3DHandle {
  press: (uid: string) => void;
}
interface Props {
  chain: PedalState[];
  selected: string | null;
  onSelect: (uid: string) => void;
  onKnob: (uid: string, id: string, v: number) => void;
  onToggle: (uid: string) => void;
  ref?: Ref<Board3DHandle>;
}

export function Board3D(props: Props) {
  const { chain, selected } = props;
  const box = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const live = useRef(props);
  live.current = props;
  const [fail, setFail] = useState('');
  const [close, setClose] = useState(false);
  const [learned, setLearned] = useState(() => { try { return localStorage.getItem('riffscan.board.used') === '1'; } catch { return false; } });
  useImperativeHandle(props.ref, () => ({ press: (uid) => stage.current?.press(uid) }), []);

  useEffect(() => {
    // The canvas is made here, not in the markup, because a closed 3D view can't be opened again on the same one.
    const canvas = document.createElement('canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '3D view of your pedalboard. The same controls are listed next to it.');
    box.current!.prepend(canvas);
    let st: Stage;
    try {
      st = new Stage(canvas);
    } catch {
      canvas.remove();
      setFail("This browser can't show the 3D view. You can still use every pedal with the controls beside it.");
      return;
    }
    stage.current = st;
    const ro = new ResizeObserver(([e]) => st.resize(e.contentRect.width, e.contentRect.height, Math.min(2, window.devicePixelRatio || 1)));
    ro.observe(box.current!);
    st.set(live.current.chain, live.current.selected);

    let held: { hit: Hit | null; x: number; y: number; lx: number; ly: number; v: number; moved: boolean } | null = null;
    let hover: Hit | null = null;
    const at = (e: { clientX: number; clientY: number }) => {
      const r = canvas.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top] as const;
    };
    const valueOf = (h: Hit) => live.current.chain.find((p) => p.uid === h.uid)?.v[h.knob!.id] ?? 0.5;
    const defOf = (h: Hit) => PEDALS[live.current.chain.find((p) => p.uid === h.uid)!.kind].knobs.find((k) => k.id === h.knob!.id)!;
    const label = () => {
      const h = held?.hit?.part === 'knob' ? held.hit : hover?.part === 'knob' ? hover : null;
      const el = tip.current!, p = h && live.current.chain.find((q) => q.uid === h.uid), s = h && st.spot(h.uid, h.knob!.id);
      el.hidden = !h || !p || !s;
      if (!h || !p || !s) return;
      const def = PEDALS[p.kind].knobs.find((k) => k.id === h.knob!.id)!;
      el.textContent = `${def.label} ${def.show(valueOf(h))}`;
      el.style.left = `${Math.max(50, Math.min(canvas.clientWidth - 50, s.x))}px`;
      el.style.top = `${Math.max(30, s.y - Math.min(s.r, 40) - 8)}px`;
    };
    st.onDraw = label;
    const down = (e: PointerEvent) => {
      if (e.button) return;
      setLearned(true); // the tip has done its job
      try { localStorage.setItem('riffscan.board.used', '1'); } catch { /* storage unavailable */ }
      const [x, y] = at(e), hit = st.pick(x, y);
      held = { hit, x, y, lx: x, ly: y, v: hit?.part === 'knob' ? valueOf(hit) : 0, moved: false };
      canvas.setPointerCapture(e.pointerId);
      if (hit?.part === 'knob') live.current.onSelect(hit.uid);
      if (hit?.part === 'foot') st.press(hit.uid);
      label();
    };
    const drag = (e: PointerEvent) => {
      const [x, y] = at(e);
      if (!held) {
        const h = st.pick(x, y);
        hover = h;
        canvas.style.cursor = h?.part === 'knob' && h.knob!.kind !== 'button' && h.knob!.kind !== 'flip' ? 'ns-resize' : h ? 'pointer' : 'grab';
        return label();
      }
      if (Math.hypot(x - held.x, y - held.y) > 4) held.moved = true;
      const press = held.hit?.knob?.kind;
      if (press === 'button' || press === 'flip') { /* these are tapped, not turned */ }
      else if (held.hit?.part === 'knob') {
        const k = held.hit.knob!, reach = k.kind === 'knob' ? 160 : Math.max(60, (st.spot(held.hit.uid, k.id)?.r ?? 30) * (k.kind === 'slider' ? 7 : 3));
        held.v = Math.max(0, Math.min(1, held.v + (held.ly - y + (k.kind === 'knob' ? (x - held.lx) * 0.6 : 0)) / (e.shiftKey ? reach * 5 : reach)));
        live.current.onKnob(held.hit.uid, k.id, snap(defOf(held.hit), held.v));
      } else if (held.moved) st.orbit(x - held.lx, y - held.ly);
      held.lx = x;
      held.ly = y;
    };
    const up = () => {
      if (held && !held.moved && held.hit) {
        if (held.hit.part === 'foot') live.current.onToggle(held.hit.uid);
        if (held.hit.knob?.steps) { // a tap moves a switch to its next position
          const steps = held.hit.knob.steps, n = (stepOf(steps, valueOf(held.hit)) + 1) % steps.length;
          live.current.onKnob(held.hit.uid, held.hit.knob.id, n / (steps.length - 1));
        }
        live.current.onSelect(held.hit.uid);
      }
      held = null;
      label();
    };
    const leave = () => { hover = null; if (!held) label(); };
    const dbl = (e: MouseEvent) => {
      const h = st.pick(...at(e));
      if (h?.knob?.steps) return; // the two taps already moved it
      if (h?.part === 'knob') {
        const p = live.current.chain.find((q) => q.uid === h.uid)!;
        live.current.onKnob(h.uid, h.knob!.id, PEDALS[p.kind].knobs.find((k) => k.id === h.knob!.id)!.def);
      } else if (h) { // on a footswitch the two taps cancel out, so this only moves the camera
        const on = st.focused !== h.uid;
        st.look(on ? h.uid : null);
        setClose(on);
      }
    };
    // Turning a knob with a finger shouldn't scroll the page, but swiping anywhere else should.
    const touch = (e: TouchEvent) => { if (e.touches.length === 1 && st.pick(...at(e.touches[0]))?.part === 'knob') e.preventDefault(); };
    const wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); st.zoom(Math.exp(-e.deltaY * 0.004)); } };
    const on = [['pointerdown', down], ['pointermove', drag], ['pointerup', up], ['pointercancel', () => { held = null; label(); }], ['pointerleave', leave], ['dblclick', dbl]] as [string, any][];
    on.forEach(([k, f]) => canvas.addEventListener(k, f));
    canvas.addEventListener('touchstart', touch, { passive: false });
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => {
      ro.disconnect();
      st.end();
      canvas.remove();
      stage.current = null;
    };
  }, []);
  useEffect(() => stage.current?.set(chain, selected), [chain, selected]);
  // Up close, the camera follows the pedal you pick.
  useEffect(() => { if (close && selected) stage.current?.look(selected); }, [close, selected]);

  if (fail) return <div className="board-stage flat"><p className="note">{fail}</p></div>;
  return (
    <div className="board-stage" ref={box}>
      <div className="knob-tip" ref={tip} hidden />
      <div className="stage-tools">
        <button type="button" className="round" aria-pressed={close} disabled={!selected} title="Look closer at the selected pedal" aria-label="Look closer at the selected pedal" onClick={() => { if (close) stage.current?.look(null); setClose(!close); }}><Icon name="target" /></button>
        <button type="button" className="round" aria-label="Zoom out" title="Zoom out" onClick={() => stage.current?.zoom(1 / 1.25)}><Icon name="minus" /></button>
        <button type="button" className="round" aria-label="Zoom in" title="Zoom in" onClick={() => stage.current?.zoom(1.25)}><Icon name="plus" /></button>
        <button type="button" className="round" aria-label="Reset the view" title="Reset the view" onClick={() => { stage.current?.home(); setClose(false); }}><Icon name="reset" /></button>
      </div>
      {!learned && !close && <p className="stage-hint">Drag a knob up or down. Tap a footswitch. Drag the board to turn it.</p>}
      {!chain.length && <p className="stage-empty-note">Your board is empty. Add a pedal below.</p>}
    </div>
  );
}
