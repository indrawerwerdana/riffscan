// Setlists: ordered song lists for a gig or a practice session. Kept in memory, saved to IndexedDB.
import { createStore, del, set, values } from 'idb-keyval';
import { useSyncExternalStore } from 'react';
import type { Setlist } from '../types';
import { getSettings, updateSettings, useSettings } from './settings';

const db = createStore('riffscan-setlists', 'setlists');
const listeners = new Set<() => void>();
let all: Setlist[] | null = null;
let loading: Promise<void> | null = null;

function commit(next: Setlist[]) {
  all = next;
  listeners.forEach((l) => l());
}
function load() {
  loading ??= (values(db) as Promise<Setlist[]>)
    .then((v) => commit(v.sort((a, b) => a.createdAt - b.createdAt)))
    .catch(() => commit([]));
  return loading;
}
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  load();
  return () => listeners.delete(cb);
};

const pick = (list: Setlist[], id: string) => list.find((s) => s.id === id) ?? list[0] ?? null;

/** All setlists plus the one being edited / played. `null` while loading. */
export function useSetlists(): { sets: Setlist[] | null; active: Setlist | null } {
  const sets = useSyncExternalStore(subscribe, () => all);
  const { activeSetlist } = useSettings();
  return { sets, active: sets ? pick(sets, activeSetlist) : null };
}

export async function createSetlist(name: string, songIds: string[] = []): Promise<Setlist> {
  await load();
  const s: Setlist = { id: crypto.randomUUID?.() ?? String(Date.now()), name, createdAt: Date.now(), songIds, slotMinutes: 45 };
  commit([...all!, s]);
  updateSettings({ activeSetlist: s.id });
  await set(s.id, s, db);
  return s;
}

export async function patchSetlist(id: string, patch: Partial<Setlist>) {
  await load();
  const cur = all!.find((s) => s.id === id);
  if (!cur) return;
  const next = { ...cur, ...patch };
  commit(all!.map((s) => (s.id === id ? next : s)));
  await set(id, next, db);
}

export async function deleteSetlist(id: string) {
  await load();
  commit(all!.filter((s) => s.id !== id));
  await del(id, db);
}

/** Add or remove a song in the active setlist. The first song creates a setlist. */
export async function toggleInSetlist(songId: string) {
  await load();
  const cur = pick(all!, getSettings().activeSetlist);
  if (!cur) return void (await createSetlist('My setlist', [songId]));
  await patchSetlist(cur.id, { songIds: cur.songIds.includes(songId) ? cur.songIds.filter((x) => x !== songId) : [...cur.songIds, songId] });
}

export async function moveInSetlist(set: Setlist, from: number, to: number) {
  if (to < 0 || to >= set.songIds.length) return;
  const ids = [...set.songIds];
  ids.splice(to, 0, ...ids.splice(from, 1));
  await patchSetlist(set.id, { songIds: ids });
}

export async function forgetSong(songId: string) {
  await load();
  for (const s of all!) if (s.songIds.includes(songId)) await patchSetlist(s.id, { songIds: s.songIds.filter((x) => x !== songId) });
}
