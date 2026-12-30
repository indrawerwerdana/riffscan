// The user's pedalboard, saved in this browser.
import { useSyncExternalStore } from 'react';
import { makePedal, PEDALS, type PedalState } from '../fx/pedals';

export interface Board {
  chain: PedalState[];
  amp: boolean; // amp and speaker after the pedals
  name: string;
}
const KEY = 'riffscan.board.v1';
const listeners = new Set<() => void>();
const first = (): Board => ({ chain: [makePedal('comp', {}, false), makePedal('over'), makePedal('chorus', {}, false), makePedal('delay'), makePedal('reverb')], amp: true, name: 'My board' });
let board: Board = load();

function load(): Board {
  try {
    const b = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Board | null;
    if (b && Array.isArray(b.chain)) {
      // Drop pedals this version doesn't know and fill in knobs that are new.
      return { ...first(), ...b, chain: b.chain.filter((p) => PEDALS[p.kind]).map((p) => ({ ...p, v: { ...makePedal(p.kind).v, ...p.v } })) };
    }
  } catch {
    /* storage unavailable or damaged */
  }
  return first();
}
export const getBoard = () => board;
export function setBoard(patch: Partial<Board>) {
  board = { ...board, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(board));
  } catch {
    /* storage unavailable */
  }
  listeners.forEach((l) => l());
}
export const useBoard = () => useSyncExternalStore((cb) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
}, () => board);

/** Swaps in a whole new chain and remembers the old one, so the pedalboard page can offer to bring it back. */
let replaced: { board: Board; text: string } | null = null;
export function loadBoard(chain: PedalState[], name: string) {
  replaced = { board, text: `${name} loaded` };
  setBoard({ chain, name });
}
export const lastReplaced = () => {
  const r = replaced;
  replaced = null;
  return r;
};
