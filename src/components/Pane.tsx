import { useId, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

const remembered = new Map<string, boolean>();

/** One collapsible group in the inspector. Remembers whether it was open while the app runs. */
export function Pane({ title, open: first = true, children }: { title: string; open?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(remembered.get(title) ?? first);
  const id = useId();
  return (
    <section className="pane">
      <h2>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => { remembered.set(title, !open); setOpen(!open); }}>
          {title}<Icon name={open ? 'up' : 'down'} size={18} />
        </button>
      </h2>
      {open && <div className="pane-body" id={id}>{children}</div>}
    </section>
  );
}
