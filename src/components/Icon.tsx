import { HUGE } from './hugeicons';

export type IconName = keyof typeof HUGE;
const SOLID = new Set<string>(['play', 'pause', 'stop']);

/** Hugeicons. Play, pause and stop are drawn solid so the main control is easy to spot. */
export function Icon({ name, size = 18, solid }: { name: IconName; size?: number; solid?: boolean }) {
  const paths = HUGE[name] as [string, (1 | 2)?][];
  const fill = solid ?? SOLID.has(name);
  return (
    <svg className="ic" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      {/* The outer edge comes first in each path, so keeping only that part fills the shape. */}
      {paths.map(([d, how], i) => how === 2 ? <path key={i} d={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /> : <path key={i} d={fill ? d.slice(0, d.indexOf('Z') + 1) : d} fillRule={how ? 'evenodd' : 'nonzero'} clipRule={how ? 'evenodd' : 'nonzero'} />)}
    </svg>
  );
}

export function BrandMark({ size = 40 }: { size?: number }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg width={size * 0.52} height={size * 0.52} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round">
        <path d="M5 10v4M9.5 6v12M14 9v6M18.5 11v2" />
      </svg>
    </span>
  );
}
