/* A song inside a link. Instruments only need the notes, not a recording, so the whole song fits in the address itself.
   The part after # never leaves the browser, so no server sees or keeps it. */
/* global Catalog */
import { song, newSong, isTune, beatTrack, tuneTrack, chordTrack, bassTrack } from './song.js';
import { db, uid } from './db.js';
/* Links made inside the phone apps need the address of your website, for example https://hummingbird.example.com */
const SITE = '';
export const canLink = () => 'CompressionStream' in window && (location.protocol.startsWith('http') && !window.Capacitor || !!SITE);
const FPS = 200, MOST = 6e6;
/* a link can come from anyone, so opening one stops at a sensible size */
async function squash(u, way) { const r = new Blob([u]).stream().pipeThrough(way === 'in' ? new CompressionStream('deflate-raw') : new DecompressionStream('deflate-raw')).getReader(), all = []; let n = 0; for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > MOST) { r.cancel(); throw new Error('size'); } all.push(value); } const o = new Uint8Array(n); n = 0; for (const p of all) { o.set(p, n); n += p.length; } return o; }
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }, un64 = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

/* a curve as few straight lines, never further off than `tol` */
function lines(v, a, b, tol) { const keep = [a], go = (x, y) => { let m = 0, k = -1; for (let i = x + 1; i < y; i++) { const d = Math.abs(v[i] - (v[x] + (v[y] - v[x]) * (i - x) / (y - x))); if (d > m) { m = d; k = i; } } if (m > tol) { go(x, k); go(k, y); } else keep.push(y); }; if (b > a) go(a, b); return keep; }
class Out { constructor() { this.a = []; } u(n) { while (n > 127) { this.a.push(n & 127 | 128); n >>>= 7; } this.a.push(n); } s(n) { this.u(n < 0 ? -n * 2 - 1 : n * 2); } }
class In { constructor(u) { this.u8 = u; this.i = 0; } u() { let n = 0, k = 0, b; do { b = this.u8[this.i++]; n |= (b & 127) << k; k += 7; } while (b & 128); return n; } s() { const n = this.u(); return n & 1 ? -(n + 1) / 2 : n / 2; } }
export function packTrack(t) {
  const o = new Out(), runs = []; o.u(t.n); o.s(Math.round(t.gate)); o.s(Math.round(t.ref)); let s = -1; for (let i = 0; i <= t.n; i++) { const v = i < t.n && t.midi[i] === t.midi[i]; if (v && s < 0) s = i; if (!v && s >= 0) { if (i - s > 3) runs.push([s, i - 1]); s = -1; } } o.u(runs.length); let end = 0;
  for (const [a, b] of runs) { o.u(a - end); for (const [arr, tol, k] of [[t.midi, 0.12, 10], [t.db, 1.6, 1]]) { const p = lines(arr, a, b, tol); o.u(p.length); let x = a, y = 0; for (const i of p) { const v = Math.round(arr[i] * k); o.u(i - x); o.s(v - y); x = i; y = v; } } end = b; } return new Uint8Array(o.a);
}
export function openTrack(u) {
  const r = new In(u), n = r.u(); if (n > FPS * 300) throw new Error('size'); const gate = r.s(), ref = r.s(), midi = new Float32Array(n).fill(NaN), db_ = new Float32Array(n).fill(gate - 20), conf = new Float32Array(n), m = r.u(); let end = 0;
  for (let q = 0; q < m; q++) { const a = end + r.u(); for (const [arr, k] of [[midi, 10], [db_, 1]]) { const c = r.u(); let x = a, y = 0, px = a, py = 0; for (let j = 0; j < c; j++) { x += r.u(); y += r.s(); const v = y / k; if (!j) arr[x] = v; else for (let i = px + 1; i <= x; i++) arr[i] = py + (v - py) * (i - px) / (x - px); px = x; py = v; } end = px; } for (let i = a; i <= end; i++) conf[i] = 1; }
  return { n, fps: FPS, midi, db: db_, conf, gate, ref, duration: n / FPS };
}
const DROP = ['art', 'length', 'created', 'updated', 'id'], fresh = { tune: s => tuneTrack(s, ''), chords: chordTrack, bass: bassTrack };
/* only what differs from an untouched track */
const base = (t, s) => t.kind === 'beat' ? (Catalog.BEATS.some(b => b.id === t.style) ? beatTrack(s, t.style) : null) : fresh[t.kind] ? fresh[t.kind](s) : null;
const round = (k, v) => typeof v === 'number' && !Number.isInteger(v) ? +v.toFixed(k === 'takeBpm' || k === 'start' || k === 'bpm' ? 4 : 3) : v;
export async function makeLink() {
  const s = JSON.parse(JSON.stringify(song.now, round)), told = new Set(), takes = [], ids = new Map(); for (const k of DROP) delete s[k];
  s.tracks = s.tracks.filter(t => { if (t.role === 'backing' && t.inst === 'voice') return false; if (t.inst === 'voice') { t.inst = 'flute'; told.add('voice'); } if (t.inst.startsWith('mine-')) { t.inst = 'violin'; told.add('mine'); } if (t.clips) { const n = t.clips.length; t.clips = t.clips.filter(k => k.bit !== 'own'); if (t.clips.length < n) told.add('sounds'); return t.clips.length; } return true; });
  for (const t of s.tracks) if (isTune(t) && !ids.has(t.take)) { const q = await db.get('takes', t.take); if (q) { ids.set(t.take, takes.length); takes.push(packTrack(q.track)); } } const short = new Map(s.tracks.map((t, i) => [t.id, i]));
  s.tracks = s.tracks.filter(t => !isTune(t) || ids.has(t.take)).map(t => { const b = base(t, song.now), o = {}; if (isTune(t)) t.take = ids.get(t.take); if (t.follow) t.follow = short.get(t.follow); if (t.clips) t.clips = t.clips.map(k => [k.bit, k.at, k.by]); t.id = short.get(t.id); for (const [k, v] of Object.entries(t)) if (!b || JSON.stringify(b[k]) !== JSON.stringify(v) || k === 'kind') o[k] = v; if (b && t.kind === 'beat') o.style = t.style; return o; });
  const head = new TextEncoder().encode(JSON.stringify(s)), out = new Out(); out.u(1); out.u(head.length); let all = [...out.a, ...head]; for (const u of takes) { const l = new Out(); l.u(u.length); all = [...all, ...l.a, ...u]; }
  return { url: (SITE && window.Capacitor ? SITE.replace(/\/$/, '') + '/studio/' : location.origin + location.pathname.replace(/index\.html$/, '')) + '#s=' + b64(await squash(Uint8Array.from(all), 'in')), left: [...told] };
}
/* A link can be written by anyone. Numbers that make no sense are pulled back into range, so a bad link gives an odd song and never a stuck page */
const within = (v, lo, hi, or) => Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or, list = (v, most) => Array.isArray(v) ? v.slice(0, most) : null, few = (v, most, lo, hi) => { const a = list(v, most); return a && a.length ? a.map(x => within(x, lo, hi, 0)) : undefined; };
function tidy(s) {
  s.bpm = within(s.bpm, 30, 300, 100); s.beats = Math.round(within(s.beats, 2, 12, 4)); s.key = Math.round(within(s.key, 0, 11, 0)); if (s.sections) { s.sections = (list(s.sections, 40) || []).filter(x => x && typeof x === 'object').map(x => ({ ...x, at: within(x.at, 0, 400, 0), n: within(x.n, 0.25, 200, 4), name: String(x.name || '') })); if (!s.sections.length) delete s.sections; }
  if (s.form) { const at = few(s.form.at, 600, 0, 400), n = Math.round(within(s.form.n, 1, 400, 0)); if (at && n) s.form = { n, at: at.map(Math.round) }; else delete s.form; }
  for (const t of s.tracks) {
    if (t.start !== undefined) t.start = within(t.start, -64, 5000, 0); for (const k of ['down', 'home']) if (t[k] !== undefined) t[k] = within(t[k], -200, 5000, 0);
    if (t.map) { let a = -Infinity, b = -Infinity; t.map = (list(t.map, 3000) || []).filter(q => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1]) && q[0] > a && q[1] > b && Math.abs(q[1]) < 5000 && ((a = q[0]), (b = q[1]), true)); if (t.map.length < 2) delete t.map; }
    if (t.cut) { t.cut = few(t.cut, 2, 0, 5000); if (!t.cut || t.cut.length < 2 || t.cut[1] <= t.cut[0]) delete t.cut; } if (t.spots) { t.spots = few(t.spots, 64, 0, 5000); if (!t.spots) delete t.spots; }
  } return s;
}
export async function openLink(code) {
  const u = await squash(un64(code), 'out'), r = new In(u); if (r.u() !== 1) throw new Error('version'); const n = r.u(), m = JSON.parse(new TextDecoder().decode(u.subarray(r.i, r.i + n))); r.i += n; const takes = []; while (r.i < u.length) { const l = r.u(); takes.push(openTrack(u.subarray(r.i, r.i + l))); r.i += l; } const ids = [];
  for (const track of takes) { const id = uid('take'); await db.put('takes', { id, track, linked: true, made: Date.now() }); ids.push(id); }
  const s = { ...newSong(), ...m, id: uid('song'), name: String(m.name || 'Song').slice(0, 60) }, key = new Map(), known = t => t.kind === 'bits' || t.inst === undefined || Catalog.byId[t.inst]; s.tracks = m.tracks.slice(0, 24).filter(t => fresh[t.kind] || t.kind === 'beat' || t.kind === 'bits').filter(t => t.kind !== 'tune' || ids[t.take]).map(t => { if (!known(t)) t.inst = t.kind === 'beat' ? 'kit-studio' : 'violin'; return t; }).map(t => { const b = base({ ...t, inst: t.inst || '' }, s) || {}, o = { ...b, ...t, id: uid(t.kind) }; key.set(t.id, o.id); return o; }); for (const t of s.tracks) { if (isTune(t)) { t.take = ids[t.take]; t.linked = true; } if (t.follow !== undefined) t.follow = key.get(t.follow); if (t.clips) t.clips = t.clips.map(([bit, at, by]) => ({ id: uid('bit'), bit, at, ...(by ? { by } : {}) })); }
  tidy(s); await db.put('songs', s); return s;
}
