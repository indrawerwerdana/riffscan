import { memo, useEffect, useRef, useState } from 'react';
import { useTheme } from '../lib/theme';

/** Waveform bars for a slice of a track, drawn once per zoom, size or theme change. The colour is the canvas's own CSS text colour. */
export const Wave = memo(function Wave({ peaks, from, to, duration, gap = 5, bar = 2, gain = 1 }: { peaks: ArrayLike<number>; from: number; to: number; duration: number; gap?: number; bar?: number; gain?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useTheme();
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const el = ref.current;
    const g = el?.getContext('2d');
    if (!el || !g || !size.w) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    el.width = size.w * dpr;
    el.height = size.h * dpr;
    g.scale(dpr, dpr);
    g.fillStyle = getComputedStyle(el).color;
    const mid = size.h / 2, n = peaks.length;
    // Bars stick to the song, not to the screen, so they don't shimmer while the view moves.
    const per = ((to - from) / size.w) * gap;
    const at = (t: number) => (t / duration) * n;
    for (let k = Math.floor(from / per); k * per < to; k++) {
      const a = at(k * per), b = at((k + 1) * per);
      let v = 0;
      if (b - a < 1.5) {
        const m = (a + b) / 2, i = Math.floor(m), f = m - i;
        v = (peaks[i] ?? 0) * (1 - f) + (peaks[i + 1] ?? 0) * f;
      } else for (let i = Math.max(0, Math.floor(a)); i < Math.min(n, Math.ceil(b)); i++) v = Math.max(v, peaks[i]);
      const h = Math.max(1.5, v * gain * (size.h - 14));
      const x = ((k * per - from) / (to - from)) * size.w;
      g.beginPath();
      g.roundRect(x, mid - h / 2, bar, h, bar / 2);
      g.fill();
    }
  }, [peaks, from, to, duration, theme, size, gap, bar, gain]);
  return <canvas ref={ref} aria-hidden="true" />;
});
