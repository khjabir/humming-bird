/* The song: what it holds, how it changes, and keeping every track's sound up to date. */
/* global Catalog, Engine */
import { db, uid } from './db.js';
import { run } from './engine.js';
import { tr } from './i18n.js';
export const song = { now: null };
export const stems = new Map();                                 // track id -> { buffer, loop, view, notes, sig, busy }
const subs = new Set(), stemSubs = new Set(); let undo = [], redo = [], lastKey = '', lastAt = 0, saveT = 0;
export const onSong = f => subs.add(f), onStem = f => stemSubs.add(f);
export const emit = what => subs.forEach(f => f(what));
export const NOTES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const SCALE_NAMES = { major: 'Major', minor: 'Minor', harmonic: 'Harmonic minor', chromatic: 'All notes', mohanam: 'Mohanam', hindolam: 'Hindolam', hamsadhwani: 'Hamsadhwani', kalyani: 'Kalyani', kharaharapriya: 'Kharaharapriya', mayamalavagowla: 'Mayamalavagowla' };
/* chords are spelled the way the key spells them: D♭ in F minor, C♯ in E major */
const FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'], SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']; export const spell = (n, s = song.now) => { const k = s && { major: s.key, minor: (s.key + 3) % 12 }[s.scale]; return (k === undefined || k === null ? NOTES : [1, 3, 5, 8, 10].includes(k) ? FLAT : [2, 4, 6, 7, 9, 11].includes(k) ? SHARP : NOTES)[n]; };
export const chordName = c => c ? spell(c.root) + ({ m: 'm', dim: '°', aug: '+' }[c.q] || '') : 'Rest';
export const spb = () => 60 / song.now.bpm;                      // seconds per beat
export const isTune = t => t.kind === 'tune', find = id => song.now && song.now.tracks.find(t => t.id === id);
export const colorOf = t => t.kind === 'beat' ? Catalog.FAMILIES.Drums.color : Catalog.colorOf(t.inst);
export const mine = new Map();                                   // instruments the person added
export const instName = id => id === 'fx' ? 'Drops and effects' : id === 'voice' ? 'Your voice' : (Catalog.byId[id] || mine.get(id) || { name: 'Instrument' }).name;
/* parts the app adds when it builds a whole song */
const PARTS = { hook: 'Opening tune', answer: 'Answers', solo: 'Solo', again: 'With variations', harm: 'Harmony', light: 'Light drums', endchords: 'Last chord', endbass: 'Last bass note', backing: 'Backing singers' };
export const nameOf = t => t.name || (t.role === 'again' && !t.vary ? 'Sung again' : PARTS[t.role]) || instName(t.inst);

/* how long things are, in beats */
const pace = t => (t.takeBpm || song.now.bpm) / song.now.bpm, since = (t, st) => st.pace ? pace(t) / st.pace : 1;   // a tempo change counts at once, before the new sound is ready
export const spanOf = t => { const st = stems.get(t.id); return st && st.span !== undefined ? st.span * since(t, st) / spb() : (t.span || 0); };
export const leadOf = t => { let s = stems.get(t.id); if (!(s && s.view) && t.follow) s = stems.get(t.follow); return s && s.view && s.view[0] ? s.view[0].t * since(t, s) / spb() : 0; };
export const every = t => { if (t.cycle) return t.cycle; const b = song.now.beats, a = Math.floor((t.start + leadOf(t)) / b + 0.12) * b, e = t.start + spanOf(t); return Math.max(b, Math.ceil((e - a) / b - 0.12) * b); };
/* A take sung without a band has a map: which moment belongs on which beat. Without one, the speed is the same all the way */
export const secAt = (t, beat) => t.map ? Engine.along(t.map, beat, true) : beat * 60 / (t.takeBpm || song.now.bpm), beatAt = (t, sec) => t.map ? Engine.along(t.map, sec) : sec * (t.takeBpm || song.now.bpm) / 60;
/* where a tune sounds, in beats: once, a number of times in a row, or at the places the arranger chose */
export const spotsOf = t => t.spots ? t.spots.map(v => t.start + v) : Array.from({ length: t.repeat || 1 }, (_, r) => r).filter(r => plays(t, firstBar(t, r))).map(r => t.start + r * every(t));
export const clipBeats = k => k.bit === 'own' ? k.len / spb() : (Catalog.bitInfo[k.bit] || { beats: 4 }).beats;
/* a drop or fill near the end makes room for itself */
const bitBars = () => { const s = song.now; let n = 0; for (const t of s.tracks) if (t.kind === 'bits') for (const k of t.clips) n = Math.max(n, k.bit === 'own' ? Math.ceil((k.at + clipBeats(k)) / s.beats - 0.12) : Math.floor(k.at / s.beats + 0.01) + 1); return n; };
export const bars = () => { const x = song.now.sections, z = x && x[x.length - 1]; return Math.max(body(), bitBars(), z ? z.at + z.n : 0); };
export function body() { const s = song.now, b = s.beats; let e = 0; for (const t of s.tracks) if (isTune(t)) e = Math.max(e, t.start + (t.spots ? t.spots[t.spots.length - 1] : ((t.repeat || 1) - 1) * every(t)) + spanOf(t)); return Math.max(s.bars || 0, Math.ceil(e / b - 0.12), s.tracks.length ? (e ? 1 : 4) : 0); }
export const len = () => bars() * song.now.beats * spb();
export const stepBeats = t => t.bars * song.now.beats / t.steps;

/* arranged songs: a track plays only in some stretches of bars. For a tune, whole repeats come and go */
export const firstBar = (t, r = 0) => Math.floor((t.start + leadOf(t)) / song.now.beats + 0.12) + Math.round(r * every(t) / song.now.beats);
export const plays = (t, bar) => !t.on || t.on.some(([a, z]) => bar >= a && bar < z);

/* ---------- rendering ---------- */
const clipKey = k => k.bit === 'own' ? 'own|' + k.take : [k.bit, spb().toFixed(5), song.now.key, song.now.scale].join('|');
const spec = t => {
  if (t.kind === 'bits') return { op: 'bits', list: [...new Set(t.clips.map(clipKey))].sort() };
  const s = song.now, q = spb(), pump = t.pump ? { pump: t.pump, beatAt: isTune(t) ? -t.start * q : 0 } : {}, key = { key: s.key, scale: t.lock === false ? 'chromatic' : s.scale };
  if (isTune(t)) return { op: 'tune', ...pump, beat: q, take: t.take, inst: t.inst, from: t.cut ? Math.max(0, secAt(t, t.cut[0])) : t.in || 0, to: t.cut ? secAt(t, t.cut[1]) : t.out || 0, ...(t.cut ? { win: [t.cut[0] * q, t.cut[1] * q] } : {}), opts: { ...(t.map ? { map: t.map, beat: q } : {}), correct: t.correct, ...key, expression: t.expression, octave: t.octave || 0, harmony: t.harmony || 0, harmonyScale: s.scale === 'chromatic' ? 'major' : s.scale, stretch: (t.takeBpm || s.bpm) / s.bpm, ...(t.notes ? { notes: t.notes } : {}), ...(t.vary ? { vary: t.vary } : {}), ...(t.inst === 'voice' ? { clean: t.clean !== false, polish: t.polish ?? 0.6 } : {}), ...(t.snap ? { snap: t.snap, grid: (t.grid || 0.5) * q, origin: (t.start - (t.cut ? t.cut[0] : 0)) * q } : {}) } };
  if (t.kind === 'beat') { const g = Engine.groove(t.lanes, t.bars, t.steps, { beat: q, beats: s.beats, swing: t.swing, feel: t.feel, late: t.late, busy: t.busy, fill: t.fill }); return { op: 'beat', kit: t.inst, hits: g.hits, secs: g.bars * s.beats * q }; }
  const n = bars(), from = Math.round(t.start / s.beats), P = (s.chords || []).length, again = P && !s.form && from % P === 0 && n - from > P, ch = Array.from({ length: again ? P : Math.max(0, n - from) }, (_, i) => again || plays(t, i + from) ? chordAt(i + from) : null), bl = s.beats * q, lo = (t.octave || 0) * 12;     // chords that come round again are made once and repeated
  if (t.last) { const home = [Engine.triads(s.key, s.scale)[0]], long = t.last * bl; return { op: 'parts', beat: q, inst: t.inst, lanes: t.kind === 'chords' ? Engine.playChords(home, 'hold', long, s.beats, 60 + lo, { feel: 0.6 }) : Engine.playBass(home, 'hold', long, s.beats, {}).map(l => l.map(e => ({ ...e, midi: e.midi + lo }))), secs: long, every: 0 }; }      // the chord a song ends on
  const play = { rich: t.rich, feel: t.feel, late: t.late, key: s.key, scale: (Engine.SCALES[s.scale] || Engine.SCALES.major).map(d => (d + s.key) % 12) };
  if (t.style === 'answer') return { op: 'parts', ...pump, beat: q, inst: t.inst, lanes: [answers(t, n)], secs: n * bl, every: 0 };
  const lanes = t.kind === 'chords' ? Engine.playChords(ch, t.style, bl, s.beats, 60 + lo, play) : Engine.playBass(ch, t.style, bl, s.beats, play).map(l => l.map(e => ({ ...e, midi: e.midi + lo }))); return { op: 'parts', ...pump, beat: q, inst: t.inst, lanes, secs: ch.length * bl, every: again ? P * bl : 0 };
};
export const baseBar = i => { const f = song.now.form; return f ? f.at[Math.min(i, f.at.length - 1)] : i; };        // in an arranged song: which bar of the tune this is
export const chordAt = i => { const c = song.now.chords || []; i = baseBar(i); if (song.now.form) return c[Math.min(i, c.length - 1)] || null; return c.length ? (i < c.length ? c[i] : c[i % c.length]) : null; };
const timers = new Map(); let ctxOf; export const useContext = f => { ctxOf = f; };
/* a finished part as an audio buffer, at the speakers' own rate, or at `rate` for saving */
async function buffer(op, body, rate) { const r = await run(op, { ...body, rate }); if (r.empty) return null; const b = new AudioBuffer({ numberOfChannels: r.channels.length, length: r.channels[0].length, sampleRate: r.sr }); r.channels.forEach((x, i) => b.copyToChannel(x, i)); return { b, r }; }
async function clip(key, rate) { const [bit, x, k, scale] = key.split('|'); if (bit !== 'own') return (await buffer('bit', { bit, beat: +x, key: +k, scale }, rate)).b; const c = await db.get('takes', x); if (!c) throw new Error('gone'); return (await buffer('convert', { channels: c.chs.map(q => Float32Array.from(q, v => v / 32768)), sr: c.sr }, rate)).b; }
const kept = new Map(); export const bitBuffer = k => byKey(clipKey(k)); async function byKey(key) { if (!kept.has(key)) { if (kept.size > 24) kept.delete(kept.keys().next().value); kept.set(key, clip(key, ctxOf().sampleRate)); kept.get(key).catch(() => kept.delete(key)); } return kept.get(key); }
export async function stemAt(t, rate) {
  const { op, ...body } = spec(t); if (op === 'bits') { const clips = new Map(); for (const k of body.list) clips.set(k, await clip(k, rate)); return { clips }; }
  const r = await buffer(op, body, rate); return r && { buffer: r.b, loop: op === 'beat' ? body.secs : 0, every: body.every || 0 };
}
export function refresh(t, wait = 0) {
  if (!t || t.recording) return; const sp = spec(t), sig = JSON.stringify(sp), st = stems.get(t.id) || {}; if (!stems.has(t.id)) stems.set(t.id, st); st.want = sig; if (st.sig === sig || st.doing === sig) return; clearTimeout(timers.get(t.id)); if (st.doing) return;
  timers.set(t.id, setTimeout(async () => {
    const cur = find(t.id); if (!cur) return; const S = spec(cur), g = JSON.stringify(S); if (g === st.sig) return; st.doing = g; st.busy = true; emit('busy');
    try {
      if (S.op === 'bits') { const m = new Map(); for (const k of S.list) m.set(k, await byKey(k)); st.clips = m; st.error = null; st.sig = g; } else {
      const { op, ...body } = S, w = isTune(cur) ? pace(cur) : 0, got = await buffer(op, body, ctxOf().sampleRate), r = got ? got.r : {}; st.error = null; st.empty = !got; st.buffer = got ? got.b : null; st.sig = g; st.pace = w; st.loop = op === 'beat' ? S.secs : 0; st.every = S.every || 0; if (r.view) { st.view = r.view; st.notes = r.notes; const l = r.view[r.view.length - 1]; st.span = l ? l.t + l.len : 0; const f = find(t.id); if (f) f.span = st.span / spb(); } if (op === 'parts') { st.notes = S.lanes.flat(); st.view = null; } if (op === 'beat') st.notes = S.hits; } }
    catch (e) { st.sig = g; st.error = e.message; st.buffer = null; }
    st.doing = null; st.busy = false; if (find(t.id)) { stemSubs.forEach(f => f(t.id)); emit('stem'); if (isTune(t)) { follow(); for (const x of song.now.tracks) if (x.style === 'answer') refresh(x); } refresh(find(t.id)); }
  }, wait));
}
/* chord and bass parts run to the end of the song, so they follow its length */
let lastBars = 0; function follow() { const b = bars(); if (b !== lastBars) { lastBars = b; for (const t of song.now.tracks) if (t.kind === 'chords' || t.kind === 'bass') refresh(t); emit('length'); } }
export function refreshAll(wait) { for (const t of song.now.tracks) refresh(t, wait); for (const id of [...stems.keys()]) if (!find(id)) { stems.delete(id); clearTimeout(timers.get(id)); stemSubs.forEach(f => f(id)); } }
export const idle = () => new Promise(ok => { const f = () => { for (const t of song.now.tracks) { const s = stems.get(t.id); if (!s || s.busy || s.doing || s.sig !== s.want) return setTimeout(f, 60); } ok(); }; f(); });

/* ---------- changing things ---------- */
/* a part that doubles a tune always sings the same take, in the same place */
function shadow(s) { for (const t of s.tracks) if (t.follow) { const o = s.tracks.find(q => q.id === t.follow); if (o) for (const k of t.cut ? ['take', 'takeBpm', 'map', 'down', 'nudge', 'snap', 'grid', 'lock', 'notes'] : ['take', 'takeBpm', 'map', 'down', 'start', 'span', 'in', 'out', 'repeat', 'cycle', 'once', 'home', 'spots', 'nudge', 'snap', 'grid', 'lock', 'notes']) if (o[k] === undefined) delete t[k]; else t[k] = o[k]; } s.tracks = s.tracks.filter(t => !t.follow || s.tracks.some(q => q.id === t.follow)); }
export function change(f, o = {}) {
  const before = JSON.stringify(song.now), r = f(song.now); shadow(song.now); if (JSON.stringify(song.now) === before) return r; const t = Date.now(); if (!(o.join || o.merge && o.merge === lastKey && t - lastAt < 1500)) { undo.push(before); if (undo.length > 60) undo.shift(); } redo = []; lastKey = o.merge || ''; lastAt = t; song.now.updated = t; refreshAll(o.wait || 0); save(); emit(o.quiet ? 'value' : 'song'); return r;
}
const go = (a, b) => { if (!a.length) return false; b.push(JSON.stringify(song.now)); song.now = JSON.parse(a.pop()); lastKey = ''; refreshAll(); save(); emit('song'); return true; };
export const undoIt = () => go(undo, redo), redoIt = () => go(redo, undo), canUndo = () => undo.length > 0, canRedo = () => redo.length > 0;
export function save() { clearTimeout(saveT); const s = song.now; saveT = setTimeout(() => { if (!s.tracks.length) return; const art = s.tracks.filter(t => t.kind !== 'bits').slice(0, 5).map(t => { const st = stems.get(t.id); if (!isTune(t)) return { k: t.kind, c: colorOf(t) }; if (!st || !st.view) return null; const p = [], total = len(); for (const v of st.view) for (let i = 0; i < v.midi.length; i += Math.max(1, v.midi.length >> 3)) p.push([+((t.start * spb() + v.t + i / 50) / total).toFixed(3), Math.round(v.midi[i] * 2) / 2]); return { k: 'tune', c: colorOf(t), p }; }); s.art = art.map((a, i) => a || (s.art || [])[i]).filter(Boolean); s.length = len(); db.put('songs', JSON.parse(JSON.stringify(s))).catch(() => emit('storage')); }, 500); }

export const newSong = () => { const d = new Date(), h = d.getHours(); return { id: uid('song'), name: tr(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()]) + ' ' + tr(h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night'), bpm: 100, beats: 4, key: 0, scale: 'major', keyAuto: true, tempoAuto: true, chordsAuto: true, chords: [], master: 0.9, finish: { id: 'balanced', amount: 0.8 }, tracks: [], created: Date.now(), updated: Date.now() }; };
export function load(s) { song.now = s; undo = []; redo = []; lastBars = 0; stems.clear(); emit('load'); refreshAll(); }
export function leave() { clearTimeout(saveT); const s = song.now; if (s && s.tracks.length) db.put('songs', JSON.parse(JSON.stringify(s))).catch(() => {}); song.now = null; stems.clear(); }

/* ---------- making tracks ---------- */
const base = kind => ({ id: uid(kind), kind, vol: 0.8, pan: 0, room: 0.25, tone: 0, mute: false, solo: false, start: 0 });
const spread = s => { const n = s.tracks.filter(t => isTune(t) && !t.follow).length; return [0, -0.3, 0.3, -0.5, 0.5, -0.15, 0.15][n % 7]; };
export const tuneTrack = (s, take, o = {}) => ({ ...base('tune'), room: 0.32, take, takeBpm: s.bpm, inst: 'violin', correct: 0.6, expression: 0.25, octave: 0, harmony: 0, snap: 0, grid: 0.5, repeat: 1, nudge: 0, in: 0, out: 0, pan: spread(s), ...o });
export function beatTrack(s, style) { const b = Catalog.BEATS.find(x => x.id === style) || Catalog.BEATS.find(x => x.beats === s.beats), lv = { X: 0.95, x: 0.7, o: 0.4, '.': 0 }, lanes = {}; for (const [l, p] of Object.entries(b.lanes)) lanes[l] = [...p].map(c => lv[c]); return { ...base('beat'), vol: 0.72, room: 0.12, inst: b.kit, style: b.id, bars: b.bars, steps: Object.values(b.lanes)[0].length, swing: b.swing || 0, feel: ['kit-club', 'kit-808', 'kit-electro'].includes(b.kit) ? 0.15 : 0.7, fill: 4, lanes }; }
export const clipOn = (st, k) => st && st.clips && st.clips.get(clipKey(k));
export function bitsTrack(s) { let t = s.tracks.find(q => q.kind === 'bits'); if (!t) { t = { ...base('bits'), inst: 'fx', room: 0.18, clips: [] }; s.tracks.push(t); } return t; }
/* ---------- an answer where the singer rests ----------
   Another instrument picks up the end of the line and hands it back. It listens to every tune in the song, so it moves when they do */
function answers(t, n) {
  const s = song.now, b = s.beats, q = spb(), sc = (Engine.SCALES[s.scale] || Engine.SCALES.major).map(d => (d + s.key) % 12).sort((x, y) => x - y), busy = [], out = [], C = Catalog.byId[t.inst] || {}, mid = 72 + (t.octave || 0) * 12; void C;
  for (const x of s.tracks) if (isTune(x) && !x.harmony && x.role !== 'lead' && !x.mute) { const st = stems.get(x.id); if (st && st.notes) for (const at of spotsOf(x)) for (const e of st.notes) busy.push([at + e.t * since(x, st) / q, at + (e.t + e.d) * since(x, st) / q, e.midi]); }
  busy.sort((x, y) => x[0] - y[0]); const near = (m, L) => { let v = m, d = 99; for (let k = m - 7; k <= m + 7; k++) if (L.includes(((k % 12) + 12) % 12) && Math.abs(k - m) < d) { d = Math.abs(k - m); v = k; } return v; }, step = (m, k) => { let v = m; while (k) { v += Math.sign(k); if (sc.includes(((v % 12) + 12) % 12)) k -= Math.sign(k); } return v; };
  let end = 0, last = null, turn = 0; const fill = (g0, g1, from, to) => {
    const a = Math.ceil((g0 + 0.3) * 2) / 2, z = g1 - 0.3; if (z - a < 1 || !from) return; const at = []; for (let v = a; v < z - 0.2 && at.length < 6; v += at.length % 3 === 2 && z - a > 2.4 ? 1 : 0.5) at.push(v); if (at.length < 2) return;
    let m = from[2]; while (m < mid - 6) m += 12; while (m > mid + 6) m -= 12; const way = [[2, -1, -1, -1, -1, -1], [0, 1, 1, 1, -1, -1], [4, -2, 1, -2, -1, -1]][turn++ % 3];
    at.forEach((v, i) => { const c = chordAt(Math.floor(v / b + 1e-6)), strong = Math.abs(v - Math.round(v)) < 0.01 || i === at.length - 1; m = i ? step(m, way[i]) : step(near(m, sc), way[0]); if (strong && c) m = near(m, Engine.chordTones(c)); const nx = at[i + 1] ?? Math.min(z, v + 1.5); out.push({ t: v * q, d: Math.max(0.12, (nx - v) * q * 0.96), midi: m, vel: -7 - (i % 2) * 2 }); }); void to;
  };
  for (const e of busy) { if (last && e[0] - end >= 1.6 && plays(t, Math.floor(end / b + 1e-6)) && e[0] - end < 3 * b) fill(end, e[0], last, e); if (e[1] > end) { end = e[1]; last = e; } }
  return out.filter(e => e.t < n * b * q);
}
/* the same music, counted twice as fast or half as fast */
export function recount(s, k) { s.bpm *= k; if (s.sections) for (const x of s.sections) { x.at *= k; x.n *= k; } for (const t of s.tracks) { if (t.on) t.on = t.on.map(q => q.map(v => v * k)); for (const w of ['sweep', 'dip']) if (t[w]) t[w] = t[w].map(q => [q[0] * k, q[1] * k, ...q.slice(2)]); if (t.cycle) t.cycle *= k; if (isTune(t)) { t.takeBpm *= k; if (t.map) t.map = t.map.map(([a, v]) => [a, v * k]); for (const w of ['down', 'home']) if (t[w] !== undefined) t[w] *= k; for (const w of ['cut', 'spots']) if (t[w]) t[w] = t[w].map(v => v * k); } if (isTune(t) || t.kind === 'bits' || t.last) t.start *= k; if (t.last) t.last *= k; if (t.clips) for (const c of t.clips) c.at *= k; } }
/* corrected notes belong to the take, so every part that uses it gets them */
export function setNotes(id, notes) { const t = find(id), was = JSON.stringify(t.notes); for (const q of song.now.tracks) if (isTune(q) && q.take === t.take && JSON.stringify(q.notes) === was) { if (notes) q.notes = notes; else delete q.notes; } }
export const chordTrack = () => ({ ...base('chords'), inst: 'piano', style: 'pulse', vol: 0.6, octave: 0, room: 0.3, feel: 0.5 });
export const bassTrack = () => ({ ...base('bass'), inst: 'bass', style: 'groove', vol: 0.75, octave: 0, room: 0.05, feel: 0.5 });
export function allNotes() { const q = spb(), out = []; for (const t of song.now.tracks) if (isTune(t) && !t.harmony && !t.follow) { const st = stems.get(t.id); if (st && st.notes) for (const at of t.home !== undefined ? [t.home] : t.spots ? spotsOf(t) : Array.from({ length: t.repeat || 1 }, (_, r) => t.start + r * every(t))) for (const n of st.notes) out.push({ ...n, t: n.t * since(t, st) + at * q }); } return out; }
/* the notes of one tune as they play now, in beats from its start */
export const heard = t => { const st = stems.get(t.id), k = st && st.notes ? since(t, st) / spb() : 0; return k ? st.notes.map(n => ({ ...n, t: n.t * k, d: n.d * k })) : []; };
export function autoChords(s = song.now) { const n = s.form ? s.form.n : Math.max(1, body()), notes = allNotes(); s.chords = notes.length ? Engine.suggestChords(notes, s.key, s.scale, n, s.beats * spb(), s.tilt, s.lush) : (s.scale === 'major' ? [[0, 5, 3, 4], [0, 4, 5, 3], [3, 4, 2, 5]] : [[0, 5, 2, 6], [0, 3, 5, 4], [5, 6, 0, 0]])[(s.tilt || 0) % 3].map(i => { const T = Engine.triads(s.key, s.scale); return T[i % T.length]; }); s.chordsAuto = true; }
