import { useState } from 'react';
import { Icon } from '../components/Icon';
import { SongCard, songKey } from '../components/SongCard';
import { fmtTime, keyLabel } from '../lib/music/theory';
import { tuningOf } from '../lib/music/tunings';
import { useLibrary } from '../lib/store/library';
import { createSetlist, deleteSetlist, moveInSetlist, patchSetlist, toggleInSetlist, useSetlists } from '../lib/store/setlists';
import { updateSettings } from '../lib/store/settings';
import type { Setlist, Song } from '../lib/types';

type Filter = 'all' | 'stems' | 'plain';
const FILTERS: [Filter, string][] = [['all', 'All'], ['stems', 'Split into tracks'], ['plain', 'Not split yet']];

export function Songbook() {
  const lib = useLibrary();
  const { sets, active } = useSetlists();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const shown = (lib ?? []).filter((s) => {
    if (filter !== 'all' && !!s.stems !== (filter === 'stems')) return false;
    return !needle || `${s.title} ${s.artist ?? ''} ${songKey(s)} ${keyLabel(s.analysis.key, s.transpose)}`.toLowerCase().includes(needle);
  });

  return (
    <div className="songbook">
      <div>
        <header className="page-head">
          <div>
            <h1 className="page-title">Songbook</h1>
            <p className="page-sub">{lib ? `${lib.length} ${lib.length === 1 ? 'song' : 'songs'} · ${lib.filter((s) => s.stems).length} split into tracks` : 'Loading…'}</p>
          </div>
          <div className="head-actions">
            <label className="sr-only" htmlFor="find">Search songs</label>
            <div className="search"><Icon name="search" size={18} /><input id="find" type="search" className="input" placeholder="Search title or key" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <a className="pill light lg" href="#/"><Icon name="plus" /> Add song</a>
          </div>
        </header>

        {lib && lib.length > 0 && (
          <div className="row" role="group" aria-label="Filter songs" style={{ gap: 8, marginBottom: 20 }}>
            {FILTERS.map(([id, label]) => (
              <button key={id} type="button" className={`pill ${filter === id ? 'is-on' : 'line'}`} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>
            ))}
          </div>
        )}

        {!lib ? (
          <div className="empty">Loading…</div>
        ) : lib.length === 0 ? (
          <div className="card empty">
            <p>Your songbook is empty. Scan a song to get its chords, key and tempo in about 10 seconds.</p>
            <a className="pill accent lg" href="#/">Scan a song</a>
          </div>
        ) : shown.length === 0 ? (
          <div className="card empty">
            <p>No songs match{needle ? ` “${q.trim()}”` : ' this filter'}.</p>
            <button type="button" className="pill line" onClick={() => { setQ(''); setFilter('all'); }}>Show all songs</button>
          </div>
        ) : (
          <div className="lib-grid">{shown.map((s) => <SongCard key={s.id} song={s} inSet={!!active?.songIds.includes(s.id)} />)}</div>
        )}
        <p className="note" style={{ marginTop: 18 }}>Songs and setlists are saved in this browser only. Clearing site data removes them.</p>
      </div>
      {lib && sets && <SetlistPanel key={active?.id ?? 'none'} lib={lib} sets={sets} active={active} />}
    </div>
  );
}

function SetlistPanel({ lib, sets, active }: { lib: Song[]; sets: Setlist[]; active: Setlist | null }) {
  const [editing, setEditing] = useState(false);
  const songs = (active?.songIds ?? []).map((id) => lib.find((s) => s.id === id)).filter((s): s is Song => !!s);
  const total = songs.reduce((a, s) => a + s.duration, 0);
  const slot = active?.slotMinutes ?? 45;
  const over = total - slot * 60;

  if (!active) {
    return (
      <aside className="setlist" aria-label="Setlist">
        <div className="eyebrow">Setlist</div>
        <h2>No setlist yet</h2>
        <p className="dim">Tap “Add to set” on a song to start one, or name it first.</p>
        <button type="button" className="pill accent lg" onClick={() => createSetlist('My setlist')}><Icon name="plus" /> New setlist</button>
      </aside>
    );
  }
  return (
    <aside className="setlist" aria-label="Setlist">
      <div>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <div className="eyebrow">Setlist</div>
          <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
            <button type="button" className="ghost-btn" aria-label="Rename setlist" title="Rename" onClick={() => setEditing(!editing)}><Icon name="edit" size={16} /></button>
            <button type="button" className="ghost-btn" aria-label="New setlist" title="New setlist" onClick={() => createSetlist(`Setlist ${sets.length + 1}`)}><Icon name="plus" size={16} /></button>
          </div>
        </div>
        {editing ? (
          <form
            className="row"
            style={{ marginTop: 8 }}
            onSubmit={(e) => {
              e.preventDefault();
              const name = (new FormData(e.currentTarget).get('name') as string).trim();
              if (name) patchSetlist(active.id, { name });
              setEditing(false);
            }}
          >
            <label className="sr-only" htmlFor="set-name">Setlist name</label>
            <input id="set-name" name="name" className="input" defaultValue={active.name} autoFocus />
            <button type="submit" className="pill accent">Save</button>
            <button type="button" className="pill line" onClick={() => { if (confirm(`Delete the setlist “${active.name}”? The songs stay in your songbook.`)) deleteSetlist(active.id); }}>Delete</button>
          </form>
        ) : sets.length > 1 ? (
          <>
            <label className="sr-only" htmlFor="set-pick">Choose a setlist</label>
            <select id="set-pick" className="set-pick" value={active.id} onChange={(e) => updateSettings({ activeSetlist: e.target.value })}>
              {sets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </>
        ) : (
          <h2>{active.name}</h2>
        )}
        <p className="dim">{songs.length} {songs.length === 1 ? 'song' : 'songs'} · {fmtTime(total)}</p>
      </div>

      <div className="inset">
        <div className="dim" style={{ fontSize: 13 }}>Key flow</div>
        <div className="key-flow">{songs.length ? songs.map(songKey).join(' → ') : 'Add a song to start'}</div>
      </div>

      <ol className="set-items">
        {songs.map((s, i) => {
          const at = active.songIds.indexOf(s.id);
          const retune = i > 0 && tuningOf(s.tuning).id !== tuningOf(songs[i - 1].tuning).id;
          return (
            <li key={s.id}>
              <span className="num">{i + 1}</span>
              <div className="what">
                <a href={`#/song/${s.id}`}>{s.title}</a>
                <div className={retune ? 'retune' : 'dim'}>{songKey(s)} · {Math.round(s.analysis.bpm)} BPM · {retune ? `retune to ${tuningOf(s.tuning).name}` : tuningOf(s.tuning).name}</div>
              </div>
              <div className="moves">
                <button type="button" className="ghost-btn" disabled={i === 0} aria-label={`Move ${s.title} up`} onClick={() => moveInSetlist(active, at, active.songIds.indexOf(songs[i - 1].id))}><Icon name="up" size={16} /></button>
                <button type="button" className="ghost-btn" disabled={i === songs.length - 1} aria-label={`Move ${s.title} down`} onClick={() => moveInSetlist(active, at, active.songIds.indexOf(songs[i + 1].id))}><Icon name="down" size={16} /></button>
              </div>
              <button type="button" className="ghost-btn" aria-label={`Remove ${s.title} from setlist`} onClick={() => toggleInSetlist(s.id)}><Icon name="close" size={16} /></button>
            </li>
          );
        })}
      </ol>

      <div className="slot">
        <div className="row dim" style={{ fontSize: 13, justifyContent: 'space-between' }}>
          <label htmlFor="slot">Slot <input id="slot" type="number" min={5} max={240} value={slot} onChange={(e) => patchSetlist(active.id, { slotMinutes: Math.max(1, Math.min(240, +e.target.value || 1)) })} /> minutes</label>
          {songs.length > 0 && <span className={over > 0 ? 'retune' : ''}>{over > 0 ? `${fmtTime(over)} over` : `${fmtTime(-over)} left`}</span>}
        </div>
        <div className="slot-bar"><i style={{ width: `${Math.min(100, (100 * total) / (slot * 60))}%` }} /></div>
        {songs.length ? (
          <a className="pill accent lg" href="#/stage"><Icon name="play" /> Open in stage mode</a>
        ) : (
          <button type="button" className="pill accent lg" disabled><Icon name="play" /> Open in stage mode</button>
        )}
      </div>
    </aside>
  );
}
