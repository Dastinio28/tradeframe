// Copies the deployed web app (public/) into www/, the Capacitor webDir.
// Web-only files (service worker, SEO, verification files) are left out;
// index.html becomes a redirect to app.html so the native shell opens the app.
import { cp, rm, mkdir, writeFile, access, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'public');
const out = path.join(root, 'www');
const skip = new Set([
  'sw.js', 'robots.txt', 'sitemap.xml', 'llms.txt', 'llms-full.txt', '404.html',
  'stats.html', 'index.html', 'manifest.webmanifest', 'favicon.ico',
]);

await access(path.join(src, 'app.html'));
await mkdir(out, { recursive: true });
// Empty www/ without removing the folder itself (a process may hold it open on Windows).
for (const f of await readdir(out)) await rm(path.join(out, f), { recursive: true, force: true });
await cp(src, out, {
  recursive: true,
  filter: (p) => {
    const rel = path.relative(src, p);
    if (!rel) return true;
    if (skip.has(rel)) return false;
    if (/^[0-9a-f]{32}\.txt$/.test(rel) || /^google[0-9a-f]+\.html$/.test(rel)) return false;
    return true;
  },
});
await writeFile(
  path.join(out, 'index.html'),
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#0d0f15"><title>Tradeframe</title><meta http-equiv="refresh" content="0;url=app.html"><style>html,body{margin:0;background:#0d0f15}</style></head><body><script>location.replace("app.html"+location.search+location.hash)</script></body></html>\n'
);
console.log('www/ ready');
