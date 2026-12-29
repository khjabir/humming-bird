/* The song: what it holds, how it changes, and keeping every track's sound up to date. */
/* global Catalog, Engine */
import { db, uid } from './db.js';
import { run } from './engine.js';
export const song = { now: null };
export const stems = new Map();                                 // track id -> { buffer, loop, view, notes, sig, busy }
const subs = new Set(), stemSubs = new Set(); let undo = [], redo = [], lastKey = '', lastAt = 0, saveT = 0;
export const onSong = f => subs.add(f), onStem = f => stemSubs.add(f);
export const emit = what => subs.forEach(f => f(what));
export const NOTES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const SCALE_NAMES = { major: 'Major', minor: 'Minor', harmonic: 'Harmonic minor', chromatic: 'All notes', mohanam: 'Mohanam', hindolam: 'Hindolam', hamsadhwani: 'Hamsadhwani', kalyani: 'Kalyani', kharaharapriya: 'Kharaharapriya', mayamalavagowla: 'Mayamalavagowla' };
export const chordName = c => c ? NOTES[c.root] + ({ m: 'm', dim: '°', aug: '+' }[c.q] || '') : 'Rest';
export const spb = () => 60 / song.now.bpm;                      // seconds per beat
export const isTune = t => t.kind === 'tune', find = id => song.now && song.now.tracks.find(t => t.id === id);
export const colorOf = t => t.kind === 'beat' ? Catalog.FAMILIES.Drums.color : Catalog.colorOf(t.inst);
export const mine = new Map();                                   // instruments the person added
export const instName = id => id === 'voice' ? 'Your voice' : (Catalog.byId[id] || mine.get(id) || { name: 'Instrument' }).name;
export const nameOf = t => t.name || instName(t.inst);

/* how long things are, in beats */
export const spanOf = t => { const st = stems.get(t.id); return st && st.span !== undefined ? st.span / spb() : (t.span || 0); };
export const leadOf = t => { const s = stems.get(t.id); return s && s.view && s.view[0] ? s.view[0].t / spb() : 0; };
export const every = t => { const b = song.now.beats, a = Math.floor((t.start + leadOf(t)) / b + 0.12) * b, e = t.start + spanOf(t); return Math.max(b, Math.ceil((e - a) / b - 0.12) * b); };
export function bars() { const s = song.now, b = s.beats; let e = 0; for (const t of s.tracks) if (isTune(t)) e = Math.max(e, t.start + ((t.repeat || 1) - 1) * every(t) + spanOf(t)); return Math.max(s.bars || 0, Math.ceil(e / b - 0.12), s.tracks.length ? (e ? 1 : 4) : 0); }
export const len = () => bars() * song.now.beats * spb();
export const stepBeats = t => t.bars * song.now.beats / t.steps;

/* ---------- rendering ---------- */
const spec = t => {
  const s = song.now, q = spb(), key = { key: s.key, scale: t.lock === false ? 'chromatic' : s.scale };
  if (isTune(t)) return { op: 'tune', take: t.take, inst: t.inst, from: t.in || 0, to: t.out || 0, opts: { correct: t.correct, ...key, expression: t.expression, octave: t.octave || 0, harmony: t.harmony || 0, harmonyScale: s.scale === 'chromatic' ? 'major' : s.scale, stretch: (t.takeBpm || s.bpm) / s.bpm, ...(t.snap ? { snap: t.snap, grid: (t.grid || 0.5) * q, origin: t.start * q } : {}) } };
  if (t.kind === 'beat') { const sb = stepBeats(t) * q, hits = []; let sd = 11; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647 - 0.5; for (const [lane, v] of Object.entries(t.lanes)) v.forEach((vel, i) => { if (vel) hits.push({ lane, t: (i + (i % 2 ? (t.swing || 0) : 0)) * sb, vel: Math.max(0.1, Math.min(1, vel + rnd() * 0.08)), wrap: 1 }); }); return { op: 'beat', kit: t.inst, hits, secs: t.bars * s.beats * q }; }
  const n = bars(), from = Math.round(t.start / s.beats), ch = Array.from({ length: Math.max(0, n - from) }, (_, i) => chordAt(i + from)), bl = s.beats * q, c = Catalog.byId[t.inst], lo = (t.octave || 0) * 12; void c;
  const lanes = t.kind === 'chords' ? Engine.playChords(ch, t.style, bl, s.beats, 60 + lo) : Engine.playBass(ch, t.style, bl, s.beats).map(l => l.map(e => ({ ...e, midi: e.midi + lo }))); return { op: 'parts', inst: t.inst, lanes, secs: ch.length * bl };
};
export const chordAt = i => { const c = song.now.chords || []; return c.length ? (i < c.length ? c[i] : c[i % c.length]) : null; };
const timers = new Map(); let ctxOf; export const useContext = f => { ctxOf = f; };
export function refresh(t, wait = 0) {
  if (!t || t.recording) return; const sp = spec(t), sig = JSON.stringify(sp), st = stems.get(t.id) || {}; if (!stems.has(t.id)) stems.set(t.id, st); st.want = sig; if (st.sig === sig || st.doing === sig) return; clearTimeout(timers.get(t.id)); if (st.doing) return;
  timers.set(t.id, setTimeout(async () => {
    const cur = find(t.id); if (!cur) return; const S = spec(cur), g = JSON.stringify(S); if (g === st.sig) return; st.doing = g; st.busy = true; emit('busy');
    try { const { op, ...body } = S, r = await run(op, body); st.error = null; st.empty = !!r.empty; if (r.empty) st.buffer = null; else { const b = ctxOf().createBuffer(r.channels.length, r.channels[0].length, r.sr); r.channels.forEach((x, i) => b.copyToChannel(x, i)); st.buffer = b; } st.sig = g; st.loop = op === 'beat' ? S.secs : 0; if (r.view) { st.view = r.view; st.notes = r.notes; const l = r.view[r.view.length - 1]; st.span = l ? l.t + l.len : 0; const f = find(t.id); if (f) f.span = st.span / spb(); } if (op === 'parts') { st.notes = S.lanes.flat(); st.view = null; } if (op === 'beat') st.notes = S.hits; }
    catch (e) { st.sig = g; st.error = e.message; st.buffer = null; }
    st.doing = null; st.busy = false; if (find(t.id)) { stemSubs.forEach(f => f(t.id)); emit('stem'); if (isTune(t)) follow(); refresh(find(t.id)); }
  }, wait));
}
/* chord and bass parts run to the end of the song, so they follow its length */
let lastBars = 0; function follow() { const b = bars(); if (b !== lastBars) { lastBars = b; for (const t of song.now.tracks) if (t.kind === 'chords' || t.kind === 'bass') refresh(t); emit('length'); } }
export function refreshAll(wait) { for (const t of song.now.tracks) refresh(t, wait); for (const id of [...stems.keys()]) if (!find(id)) { stems.delete(id); clearTimeout(timers.get(id)); stemSubs.forEach(f => f(id)); } }
export const idle = () => new Promise(ok => { const f = () => { for (const t of song.now.tracks) { const s = stems.get(t.id); if (!s || s.busy || s.doing || s.sig !== s.want) return setTimeout(f, 60); } ok(); }; f(); });

/* ---------- changing things ---------- */
export function change(f, o = {}) {
  const before = JSON.stringify(song.now), r = f(song.now); if (JSON.stringify(song.now) === before) return r; const t = Date.now(); if (!(o.merge && o.merge === lastKey && t - lastAt < 1500)) { undo.push(before); if (undo.length > 60) undo.shift(); } redo = []; lastKey = o.merge || ''; lastAt = t; song.now.updated = t; refreshAll(o.wait || 0); save(); emit(o.quiet ? 'value' : 'song'); return r;
}
const go = (a, b) => { if (!a.length) return false; b.push(JSON.stringify(song.now)); song.now = JSON.parse(a.pop()); lastKey = ''; refreshAll(); save(); emit('song'); return true; };
export const undoIt = () => go(undo, redo), redoIt = () => go(redo, undo), canUndo = () => undo.length > 0, canRedo = () => redo.length > 0;
export function save() { clearTimeout(saveT); const s = song.now; saveT = setTimeout(() => { if (!s.tracks.length) return; const art = s.tracks.slice(0, 5).map(t => { const st = stems.get(t.id); if (!isTune(t)) return { k: t.kind, c: colorOf(t) }; if (!st || !st.view) return null; const p = [], total = len(); for (const v of st.view) for (let i = 0; i < v.midi.length; i += Math.max(1, v.midi.length >> 3)) p.push([+((t.start * spb() + v.t + i / 50) / total).toFixed(3), Math.round(v.midi[i] * 2) / 2]); return { k: 'tune', c: colorOf(t), p }; }); s.art = art.map((a, i) => a || (s.art || [])[i]).filter(Boolean); s.length = len(); db.put('songs', JSON.parse(JSON.stringify(s))).catch(() => emit('storage')); }, 500); }

export const newSong = () => { const d = new Date(), h = d.getHours(); return { id: uid('song'), name: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()] + ' ' + (h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night'), bpm: 100, beats: 4, key: 0, scale: 'major', keyAuto: true, tempoAuto: true, chordsAuto: true, chords: [], master: 0.9, tracks: [], created: Date.now(), updated: Date.now() }; };
export function load(s) { song.now = s; undo = []; redo = []; lastBars = 0; stems.clear(); emit('load'); refreshAll(); }
export function leave() { clearTimeout(saveT); const s = song.now; if (s && s.tracks.length) db.put('songs', JSON.parse(JSON.stringify(s))).catch(() => {}); song.now = null; stems.clear(); }

/* ---------- making tracks ---------- */
const base = kind => ({ id: uid(kind), kind, vol: 0.8, pan: 0, room: 0.25, tone: 0, mute: false, solo: false, start: 0 });
const spread = s => { const n = s.tracks.filter(isTune).length; return [0, -0.3, 0.3, -0.5, 0.5, -0.15, 0.15][n % 7]; };
export const tuneTrack = (s, take, o = {}) => ({ ...base('tune'), take, takeBpm: s.bpm, inst: 'violin', correct: 0.6, expression: 0.25, octave: 0, harmony: 0, snap: 0, grid: 0.5, repeat: 1, nudge: 0, in: 0, out: 0, pan: spread(s), ...o });
export function beatTrack(s, style) { const b = Catalog.BEATS.find(x => x.id === style) || Catalog.BEATS.find(x => x.beats === s.beats), lv = { X: 0.95, x: 0.7, o: 0.4, '.': 0 }, lanes = {}; for (const [l, p] of Object.entries(b.lanes)) lanes[l] = [...p].map(c => lv[c]); return { ...base('beat'), vol: 0.72, room: 0.12, inst: b.kit, style: b.id, bars: b.bars, steps: Object.values(b.lanes)[0].length, swing: b.swing || 0, lanes }; }
export const chordTrack = () => ({ ...base('chords'), inst: 'piano', style: 'pulse', vol: 0.6, octave: 0, room: 0.3 });
export const bassTrack = () => ({ ...base('bass'), inst: 'bass', style: 'groove', vol: 0.75, octave: 0, room: 0.05 });
export function allNotes() { const q = spb(), out = []; for (const t of song.now.tracks) if (isTune(t) && !t.harmony) { const st = stems.get(t.id); if (st && st.notes) for (let r = 0; r < (t.repeat || 1); r++) for (const n of st.notes) out.push({ ...n, t: n.t + (t.start + r * every(t)) * q }); } return out; }
export function autoChords(s = song.now) { const n = Math.max(1, bars()), notes = allNotes(); s.chords = notes.length ? Engine.suggestChords(notes, s.key, s.scale, n, s.beats * spb()) : [0, 5, 3, 4].map(i => { const T = Engine.triads(s.key, s.scale); return T[i % T.length]; }); s.chordsAuto = true; }
