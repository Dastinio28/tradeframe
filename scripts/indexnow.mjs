// Pings IndexNow (Bing, Yandex, etc.) with every URL of public/sitemap.xml.
// Usage: node scripts/indexnow.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const host = 'tradeframe.web.app';
const keyFile = fs.readdirSync(root).find((f) => /^[0-9a-f]{32}\.txt$/.test(f));
if (!keyFile) throw new Error('IndexNow key file not found in public/');
const key = keyFile.replace(/\.txt$/, '');
const xml = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
const urlList = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host, key, keyLocation: `https://${host}/${keyFile}`, urlList }),
});
console.log(`IndexNow: HTTP ${res.status} (${urlList.length} URLs)`);
process.exit(res.status === 200 || res.status === 202 ? 0 : 1);
