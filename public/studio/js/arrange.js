/* Ready-made styles, drops and effects, and turning one short tune into a whole song. */
/* global Catalog */
import { song, change, idle, isTune, beatTrack, bassTrack, chordTrack, bitsTrack, recount, autoChords, bars, body, every, firstBar } from './song.js';
import { uid } from './db.js';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, mine = t => t.by === 'style';
export const styleOf = () => song.now.style && Catalog.STYLES.find(s => s.id === song.now.style.id);
export const arranged = () => !!song.now.sections;
const put = (s, bit, bar, by) => bitsTrack(s).clips.push({ id: uid('bit'), bit, at: bar * s.beats, by });
const sweep = (s, ...by) => { const t = s.tracks.find(q => q.kind === 'bits'); if (!t) return; t.clips = t.clips.filter(k => !by.includes(k.by)); if (!t.clips.length) s.tracks = s.tracks.filter(q => q !== t); };

/* back to the short version */
export function flat(s) { sweep(s, 'song'); for (const t of s.tracks) { delete t.on; delete t.cycle; if (t.once !== undefined) { t.repeat = t.once; delete t.once; } } delete s.sections; }
/* the speed a style likes. Counting twice or half as fast changes nothing you hear; after that it moves by an eighth at most, and never if you set the tempo yourself */
function pace(s, [lo, hi]) {
  if (s.style) { s.bpm = s.style.was; if (s.style.k !== 1) recount(s, 1 / s.style.k); }
  const mid = Math.sqrt(lo * hi), k = [1, 0.5, 2].filter(k => s.bpm * k >= 40 && s.bpm * k <= 220).reduce((a, b) => Math.abs(Math.log(s.bpm * b / mid)) < Math.abs(Math.log(s.bpm * a / mid)) - 0.05 ? b : a), any = s.tracks.some(isTune); if (k !== 1) recount(s, k);
  const was = s.bpm; if (s.chordsAuto || !s.chords.length) autoChords(s); if (s.tempoAuto) s.bpm = Math.round(any ? clamp(clamp(was, lo, hi), was / 1.125, was * 1.125) : mid); return { k, was };
}
export async function applyStyle(id) {
  const S = Catalog.STYLES.find(x => x.id === id); await idle(); let took = 0;
  change(s => {
    const long = !!s.sections; if (long) flat(s); sweep(s, 'style'); const first = !s.style, n = s.tracks.length; s.tracks = s.tracks.filter(t => !mine(t) && !(first && ['beat', 'chords', 'bass'].includes(t.kind))); took = first ? n - s.tracks.length : 0;
    const p = pace(s, S.bpm), add = (t, o) => s.tracks.push({ ...t, ...o, by: 'style' }), four = s.beats === 4;
    const [ci, cs, cv, cp] = S.chords, [bi, bs, bv, bp] = S.bass; add(chordTrack(), { inst: ci, style: cs, vol: cv, pump: cp }); add(bassTrack(), { inst: bi, style: bs, vol: bv, pump: bp });
    const beat = beatTrack(s, four ? S.beat : 'sixeight'); if (!four) beat.inst = Catalog.BEATS.find(b => b.id === S.beat).kit; add(beat, { vol: 0.8 }); if (S.beat2 && four) add(beatTrack(s, S.beat2), { vol: 0.62, room: 0.2 });
    s.style = { id, ...p }; loops(s, S); if (long) lay(s);
  }); return took;
}
/* sounds that run all the way through, such as the crackle of a record */
function loops(s, S) { for (const [bit] of S.bits || []) for (let b = 0, n = bars(), L = Catalog.bitInfo[bit].beats / s.beats; b < n; b += Math.ceil(L)) put(s, bit, b, 'style'); }
export function dropStyle() { change(s => { if (s.sections) flat(s); sweep(s, 'style'); s.tracks = s.tracks.filter(t => !mine(t)); if (s.style) { s.bpm = s.style.was; if (s.style.k !== 1) recount(s, 1 / s.style.k); } delete s.style; if (s.chordsAuto && s.chords.length) autoChords(s); }); }

/* Intro, build-up, drop, break, drop. The tune repeats; the band comes and goes around it. */
function lay(s) {
  const b = s.beats, G = Math.max(1, body()), sec = b * 60 / s.bpm, U = G * Math.ceil(4 / G), S = styleOf(), soft = S && ['lofi', 'band'].includes(S.id), fits = n => n * U * sec;
  const plan = fits(7) < 210 ? [['Intro', 1], ['Build-up', 1], ['Drop', 2], ['Break', 1], ['Drop', 2]] : fits(4) < 260 ? [['Intro', 1], ['Drop', 1], ['Break', 1], ['Drop', 1]] : [['Intro', 1], ['Drop', 1]], name = n => soft ? { Drop: 'Full band', 'Build-up': 'Verse' }[n] || n : n;
  let at = 0; s.sections = plan.map(([n, k]) => { const x = { name: name(n), what: n, at, n: k * U }; at += k * U; return x; }); const T = at, of = w => s.sections.filter(x => x.what === w), drops = of('Drop').map(x => [x.at, x.at + x.n]), up = of('Build-up').map(x => [x.at, x.at + x.n - (soft || U < 2 ? 0 : 1)]);
  let lead = true; for (const t of s.tracks) {
    if (isTune(t)) { const e = every(t) / b, r = t.repeat || 1; t.once = r; if (firstBar(t) === 0 && Math.abs(r * e - G) < 0.01) t.repeat = Math.round(T / e); else { t.cycle = G * b; t.repeat = Math.round(T / G); } if (!lead) t.on = [[plan.length > 2 ? U : 0, T]]; lead = false; }
    else if (t.kind === 'beat') t.on = t.by === 'style' && s.tracks.find(q => q.kind === 'beat' && q.by === 'style') !== t ? drops : [...up, ...drops]; else if (t.kind === 'bass') t.on = soft ? [...up, ...drops] : drops; else if (t.kind === 'chords') t.on = [[0, T]];
  }
  for (const [d] of drops) { if (soft) { if (S.id === 'band' && d) put(s, 'drumfill', d - 1, 'song'); if (S.id === 'band') put(s, 'crash', d, 'song'); continue; } if (d >= 4) put(s, 'longrise', d - 4, 'song'); else if (d >= 2) put(s, 'rise', d - 2, 'song'); if (d >= 2) put(s, 'roll', d - 2, 'song'); if (d) put(s, 'suck', d - 1, 'song'); put(s, 'boom', d, 'song'); put(s, 'crash', d + U, 'song'); }
  for (const x of of('Break')) put(s, soft ? 'crash' : 'whoosh', x.at, 'song'); if (!soft) put(s, 'boom', T, 'song'); else if (S.id === 'band') put(s, 'crash', T, 'song'); if (S) { sweep(s, 'style'); loops(s, S); }
}
export async function makeSong() { await idle(); change(s => { if (s.sections) flat(s); lay(s); }); }
export function makeShort() { change(s => { flat(s); const S = styleOf(); if (S) { sweep(s, 'style'); loops(s, S); } }); }
export function addBit(o, bar) { let id; change(s => { const t = bitsTrack(s); t.clips.push({ id: uid('bit'), at: bar * s.beats, ...o }); id = t.id; }); return id; }
