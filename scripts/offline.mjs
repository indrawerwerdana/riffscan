// Vite plugin: writes sw.js, the service worker that keeps the app working without internet.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const LIMIT = 5e6; // bigger files are saved the first time they are used, not up front

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.name.startsWith('.') ? [] : e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

export function offline() {
  let root = '';
  return {
    name: 'riffscan-offline',
    apply: 'build',
    configResolved: (c) => { root = c.publicDir; },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const hash = createHash('sha256');
        const files = [], later = [];
        for (const [name, f] of Object.entries(bundle).sort(([a], [b]) => (a < b ? -1 : 1))) {
          const body = f.type === 'chunk' ? f.code : f.source;
          if (/\.(map|woff)$/.test(name)) continue;
          if (Buffer.byteLength(body) > LIMIT) { later.push(name); continue; }
          hash.update(name).update(body);
          files.push(name);
        }
        for (const path of walk(root).sort()) {
          if (statSync(path).size > LIMIT) continue;
          hash.update(readFileSync(path));
          files.push(relative(root, path).split('\\').join('/'));
        }
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: worker(hash.digest('hex').slice(0, 12), files, later) });
      },
    },
  };
}

const worker = (version, files, later) => `// Made by scripts/offline.mjs at build time.
const APP = 'riffscan-app-${version}', BIG = 'riffscan-big-v1';
const FILES = ${JSON.stringify(files)};
const LATER = ${JSON.stringify(later)}; // big files, saved when first used
const SAME = { ignoreVary: true }; // some servers mark files as different per origin; ours never are

addEventListener('install', (e) => e.waitUntil((async () => {
  const app = await caches.open(APP);
  await Promise.all(FILES.map(async (f) => {
    // Files in assets/ have their content in the name, so one from an older version can be reused.
    const old = f.startsWith('assets/') && await caches.match(f, SAME);
    const r = old || await fetch(f, { cache: 'no-cache' });
    if (!r.ok) throw new Error(f + ' ' + r.status); // try again on the next visit
    await app.put(f, r);
  }));
})()));

// Runs only once no open tab uses the old version. Other caches, such as the saved AI models, are left alone.
addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('riffscan-app-') && k !== APP) await caches.delete(k);
  // Drop files that only older versions used, or they would pile up with every release.
  const big = await caches.open(BIG), base = new URL('./', location.href).pathname;
  for (const r of await big.keys()) if (!LATER.includes(new URL(r.url).pathname.slice(base.length))) await big.delete(r);
  await clients.claim();
})()));

addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url), base = new URL('./', location.href);
  if (req.method !== 'GET' || req.headers.has('range') || url.origin !== location.origin || !url.pathname.startsWith(base.pathname)) return;
  if (req.mode === 'navigate') e.respondWith(page(req));
  else e.respondWith(file(req, url.pathname.slice(base.pathname.length)));
});

// Newest page first, the saved one if the network is slow or gone.
async function page(req) {
  const app = await caches.open(APP);
  const saved = () => app.match('index.html', SAME);
  const net = fetch(req);
  net.catch(() => {});
  try {
    const r = await Promise.race([net, new Promise((_, no) => setTimeout(no, 3000))]);
    return r.ok ? r : (await saved()) || r;
  } catch {
    return (await saved()) || net;
  }
}
async function file(req, path) {
  const app = await caches.open(APP), big = await caches.open(BIG);
  const hit = (await app.match(req, SAME)) || (await big.match(req, SAME));
  if (hit) return hit;
  const r = await fetch(req);
  if (r.status === 200 && path.startsWith('assets/')) await big.put(req, r.clone()).catch(() => {}); // no room: still works online
  return r;
}
`;
