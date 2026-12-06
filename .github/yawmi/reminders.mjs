#!/usr/bin/env node
/*
  يومي — scheduled reminders.
  Runs from a GitHub Actions cron every ~10 minutes. Works out which reminders
  are due right now in Africa/Cairo, then sends them through OneSignal.
  Everything is configured in ./reminders.json. Nothing else needs editing.

  Local dry run:
    DRY_RUN=1 node .github/yawmi/reminders.mjs
    DRY_RUN=1 AT=2026-12-07T21:31 node .github/yawmi/reminders.mjs
*/
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CFG = JSON.parse(fs.readFileSync(path.join(HERE, 'reminders.json'), 'utf8'));
const TZ = CFG.timezone || 'Africa/Cairo';
const APP_ID = process.env.ONESIGNAL_APP_ID || CFG.appId;
const API_KEY = process.env.ONESIGNAL_REST_KEY || '';
const WINDOW = Number(process.env.WINDOW_MINUTES || CFG.windowMinutes || 20);
const argv = process.argv.slice(2);
const argOf = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const DRY = /^(1|true|yes)$/i.test(process.env.DRY_RUN || '') || argv.includes('--dry-run');
const AT = process.env.AT || argOf('--at') || '';

/* ---------- time helpers (Cairo wall clock, whatever the runner's tz) ---------- */
function partsIn(date, tz) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false, weekday: 'short',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
  const p = {};
  for (const { type, value } of dtf.formatToParts(date)) p[type] = value;
  if (p.hour === '24') p.hour = '00';
  return p;
}
function offsetHours(date, tz) {
  const p = partsIn(date, tz);
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUTC - date.getTime()) / 60000) / 60;
}
function resolveNow() {
  if (AT) {
    const m = AT.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
    if (!m) throw new Error(`--at must look like 2026-12-07T21:30 (got "${AT}")`);
    const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    const off = offsetHours(new Date(guess), TZ);
    const instant = new Date(guess - off * 3600000);
    return { instant, ...partsIn(instant, TZ) };
  }
  const instant = new Date();
  return { instant, ...partsIn(instant, TZ) };
}
const parseHHMM = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
const pad = (n) => String(n).padStart(2, '0');
function fmt12(mins) {
  const m = ((mins % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60), mm = m % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${pad(mm)} ${h24 < 12 ? 'ص' : 'م'}`;
}

/* ---------- prayer times: Egyptian General Authority (same math as the app) ---------- */
const D2R = Math.PI / 180;
const dsin = (d) => Math.sin(d * D2R), dcos = (d) => Math.cos(d * D2R), dtan = (d) => Math.tan(d * D2R);
const dasin = (x) => Math.asin(x) / D2R, dacos = (x) => Math.acos(x) / D2R, datan = (x) => Math.atan(x) / D2R;
const datan2 = (y, x) => Math.atan2(y, x) / D2R;
const fixAngle = (a) => { a -= 360 * Math.floor(a / 360); return a < 0 ? a + 360 : a; };
const fixHour = (a) => { a -= 24 * Math.floor(a / 24); return a < 0 ? a + 24 : a; };

function julianDay(y, m, d) {
  if (m <= 2) { y -= 1; m += 12; }
  const A = Math.floor(y / 100), B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
}
function sunPosition(jd) {
  const D = jd - 2451545.0;
  const g = fixAngle(357.529 + 0.98560028 * D);
  const q = fixAngle(280.459 + 0.98564736 * D);
  const L = fixAngle(q + 1.915 * dsin(g) + 0.020 * dsin(2 * g));
  const e = 23.439 - 0.00000036 * D;
  const RA = fixHour(datan2(dcos(e) * dsin(L), dcos(L)) / 15);
  return { decl: dasin(dsin(e) * dsin(L)), eqt: fixHour(q / 15 - RA + 12) - 12 };
}
function prayerTimes(y, mo, d, city, tzHours) {
  const jd = julianDay(y, mo, d) - city.lng / (15 * 24);
  const { decl, eqt } = sunPosition(jd);
  const dhuhr = 12 + tzHours - city.lng / 15 - eqt;
  const hourAngle = (angle) => {
    const cosH = (-dsin(angle) - dsin(decl) * dsin(city.lat)) / (dcos(decl) * dcos(city.lat));
    if (cosH > 1 || cosH < -1) return null;
    return dacos(cosH) / 15;
  };
  const asrAngle = -datan(1 / (1 + dtan(Math.abs(city.lat - decl))));
  const t = (angle, fallback) => { const v = hourAngle(angle); return v == null ? fallback : v; };
  const times = {
    fajr: dhuhr - t(19.5, 1.2),
    sunrise: dhuhr - t(0.833, 0.9),
    dhuhr: dhuhr + 1 / 60,
    asr: dhuhr + t(asrAngle, 3.5),
    maghrib: dhuhr + t(0.833, 6.1),
    isha: dhuhr + t(17.5, 1.4)
  };
  const out = {};
  for (const k of Object.keys(times)) out[k] = Math.round(times[k] * 60);
  return out;
}
const PRAYER_DEFS = [
  { key: 'fajr', name: 'الفجر', tail: ' · قوم صلّي 🤲' },
  { key: 'dhuhr', name: 'الظهر', tail: ' · خد بريك وصلّي 🕌' },
  { key: 'asr', name: 'العصر', tail: ' 🕌' },
  { key: 'maghrib', name: 'المغرب', tail: ' · متأخرش 🌇' },
  { key: 'isha', name: 'العشاء', tail: ' · اقفل يومك بالورد 🌙' }
];

/* ---------- what is due right now ---------- */
function todayItems(now) {
  const y = +now.year, mo = +now.month, d = +now.day;
  const items = [];
  if (!CFG.prayers || CFG.prayers.enabled !== false) {
    const off = Number(CFG.prayers?.offsetMinutes || 0);
    const tzHours = offsetHours(new Date(Date.UTC(y, mo - 1, d, 12)), TZ);
    const raw = prayerTimes(y, mo, d, CFG.city, tzHours);
    for (const p of PRAYER_DEFS) {
      const mins = raw[p.key] + off;
      items.push({ id: `prayer-${p.key}`, mins, title: 'يومي', body: `${p.name} أذّن — ${fmt12(mins)}${p.tail}` });
    }
  }
  for (const r of CFG.reminders || []) {
    if (r.enabled === false) continue;
    const days = r.days;
    const dayOk = !days || days === 'all' || (Array.isArray(days) && days.includes(now.weekday));
    if (!dayOk) continue;
    items.push({ id: r.id, mins: parseHHMM(r.time), title: r.title || 'يومي', body: r.body, url: r.url });
  }
  return items.sort((a, b) => a.mins - b.mins);
}

/* deterministic UUIDv5-shaped key so a retried or overlapping run cannot send twice */
function keyFor(text) {
  const h = crypto.createHash('sha1').update(text).digest('hex');
  const s = h.slice(0, 32).split('');
  s[12] = '5';
  s[16] = ((parseInt(s[16], 16) & 0x3) | 0x8).toString(16);
  const j = s.join('');
  return `${j.slice(0, 8)}-${j.slice(8, 12)}-${j.slice(12, 16)}-${j.slice(16, 20)}-${j.slice(20)}`;
}

async function send(item, dateKey) {
  const payload = {
    app_id: APP_ID,
    included_segments: [CFG.segment || 'Active Subscriptions'],
    headings: { en: item.title, ar: item.title },
    contents: { en: item.body, ar: item.body },
    url: item.url || CFG.appUrl,
    chrome_web_icon: CFG.iconUrl,
    idempotency_key: keyFor(`yawmi|${dateKey}|${item.id}`)
  };
  if (DRY) {
    console.log(`[dry] ${fmt12(item.mins)} ${item.id} :: ${JSON.stringify(payload)}`);
    return { dry: true };
  }
  const res = await fetch('https://api.onesignal.com/notifications', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Key ${API_KEY}` },
    body: JSON.stringify(payload)
  });
  const text = await res.text();
  console.log(`[send] ${fmt12(item.mins)} ${item.id} -> ${res.status} ${text}`);
  if (!res.ok) throw new Error(`OneSignal ${res.status}: ${text}`);
  return JSON.parse(text);
}

async function main() {
  const now = resolveNow();
  const dateKey = `${now.year}-${now.month}-${now.day}`;
  const nowMins = +now.hour * 60 + +now.minute;
  const all = todayItems(now);
  console.log(`now ${dateKey} ${pad(+now.hour)}:${pad(+now.minute)} ${now.weekday} (${TZ}) window ${WINDOW}m`);
  console.log('today:', all.map((i) => `${fmt12(i.mins)} ${i.id}`).join(' | '));

  const due = all.filter((i) => nowMins >= i.mins && nowMins < i.mins + WINDOW);
  if (!due.length) { console.log('nothing due'); return; }

  if (!DRY && !API_KEY) {
    console.log('::warning::ONESIGNAL_REST_KEY is not set, so nothing was sent. Add it under Settings > Secrets and variables > Actions.');
    return;
  }
  for (const item of due) await send(item, dateKey);
}

main().catch((err) => { console.error(err); process.exit(1); });
