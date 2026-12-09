// Сообщает Bing, Яндексу и другим поисковикам IndexNow о новых и изменённых страницах.
// Запускать ПОСЛЕ того, как Vercel выложил сайт (страницы уже должны открываться).
//   npm run indexnow                      — страницы с lastmod за последние 7 дней (по живому sitemap)
//   npm run indexnow -- --since 2026-12-01 — страницы с lastmod не раньше даты
//   npm run indexnow -- --all             — все страницы из sitemap
//   npm run indexnow -- https://chikchirik.kz/blog/... [ещё адреса]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HOST = 'chikchirik.kz';
const keyFile = fs.readdirSync(path.join(ROOT, 'deploy-root')).find((f) => /^[0-9a-f]{32}\.txt$/.test(f));
if (!keyFile) throw new Error('Нет ключа IndexNow в deploy-root/<key>.txt');
const KEY = keyFile.replace('.txt', '');

const args = process.argv.slice(2);
let urls = args.filter((a) => a.startsWith('https://'));
if (!urls.length) {
  const xml = await (await fetch(`https://${HOST}/sitemap.xml`)).text();
  const entries = [...xml.matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)].map((m) => ({ loc: m[1], lastmod: m[2] }));
  const i = args.indexOf('--since');
  const since = args.includes('--all') ? '0000-00-00'
    : i >= 0 ? args[i + 1]
    : new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  urls = entries.filter((e) => e.lastmod >= since).map((e) => e.loc);
  console.log(`sitemap: ${entries.length} адресов, отправляю ${urls.length} (lastmod >= ${since})`);
}
if (!urls.length) { console.log('Нечего отправлять'); process.exit(0); }

// ключ должен открываться на живом сайте, иначе IndexNow отклонит запрос
const live = await fetch(`https://${HOST}/${KEY}.txt`).then((r) => (r.ok ? r.text() : ''));
if (live.trim() !== KEY) throw new Error(`Ключ https://${HOST}/${KEY}.txt ещё не опубликован — сначала задеплойте сайт`);

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: HOST, key: KEY, keyLocation: `https://${HOST}/${KEY}.txt`, urlList: urls }),
});
console.log(`IndexNow: HTTP ${res.status}${res.status === 200 || res.status === 202 ? ' — принято' : ' — ' + (await res.text())}`);
urls.forEach((u) => console.log('  ' + u));
