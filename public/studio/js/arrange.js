/* Ready-made styles, balancing the parts, drops and effects, and turning one short tune into a whole song. */
/* global Catalog, Engine */
import { song, stems, change, idle, isTune, beatTrack, bassTrack, chordTrack, tuneTrack, bitsTrack, recount, autoChords, bars, body, every, firstBar } from './song.js';
import { audible } from './player.js';
import { uid } from './db.js';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, ours = t => t.by === 'style';
export const styleOf = () => song.now.style && Catalog.STYLES.find(s => s.id === song.now.style.id);
export const arranged = () => !!song.now.sections;
export const versions = S => Math.max(2, ...['beat', 'bass', 'chords', 'extra', 'lead'].map(k => (S[k] || []).length));
const put = (s, bit, bar, by) => bitsTrack(s).clips.push({ id: uid('bit'), bit, at: bar * s.beats, by });
const sweep = (s, ...by) => { const t = s.tracks.find(q => q.kind === 'bits'); if (!t) return; t.clips = t.clips.filter(k => !by.includes(k.by)); if (!t.clips.length) s.tracks = s.tracks.filter(q => q !== t); };

/* back to the short version */
export function flat(s) { sweep(s, 'song'); for (const t of s.tracks) { for (const k of ['on', 'cycle', 'sweep', 'dip']) delete t[k]; if (t.once !== undefined) { t.repeat = t.once; delete t.once; } } delete s.sections; }
/* the speed a style likes. Counting twice or half as fast changes nothing you hear; after that it moves by an eighth at most, and never if you set the tempo yourself */
function pace(s, [lo, hi]) {
  if (s.style) { s.bpm = s.style.was; if (s.style.k !== 1) recount(s, 1 / s.style.k); }
  const mid = Math.sqrt(lo * hi), k = [1, 0.5, 2].filter(k => s.bpm * k >= 40 && s.bpm * k <= 220).reduce((a, b) => Math.abs(Math.log(s.bpm * b / mid)) < Math.abs(Math.log(s.bpm * a / mid)) - 0.05 ? b : a), any = s.tracks.some(isTune); if (k !== 1) recount(s, k);
  const was = s.bpm; if (s.chordsAuto || !s.chords.length) autoChords(s); if (s.tempoAuto) s.bpm = Math.round(any ? clamp(clamp(was, lo, hi), was / 1.125, was * 1.125) : mid); return { k, was };
}
/* `v` is the version. Returns how many of your own parts it replaced */
export async function applyStyle(id, v = 0, join = false) {
  const S = Catalog.STYLES.find(x => x.id === id), pick = L => L && L.length ? L[v % L.length] : null; await idle(); let took = 0;
  change(s => {
    const long = !!s.sections; if (long) flat(s); sweep(s, 'style'); const first = !s.style, n = s.tracks.length; s.tracks = s.tracks.filter(t => !ours(t) && !(first && ['beat', 'chords', 'bass'].includes(t.kind))); took = first ? n - s.tracks.length : 0; s.tilt = v % 3; s.lush = S.rich || 0;
    const p = pace(s, S.bpm), four = s.beats === 4, P = S.pump || {}, tune = s.tracks.find(t => isTune(t) && !t.follow), add = (role, t, o) => s.tracks.push({ ...t, feel: S.feel || 0, ...(S.late ? { late: S.late } : {}), ...o, by: 'style', role, ...(P[role] ? { pump: P[role] } : {}) });
    const c = pick(S.chords), b = pick(S.bass), x = pick(S.extra), l = pick(S.lead), rich = S.rich || 0;
    if (l && tune) { const at = s.tracks.indexOf(tune) + 1, t = { ...tuneTrack(s, tune.take, { ...JSON.parse(JSON.stringify(tune)), id: uid('tune') }), inst: l[0], octave: (tune.octave || 0) + l[1], name: '', by: 'style', role: 'lead', when: l[2], follow: tune.id, mute: false, solo: false, pan: 0, ...(P.lead ? { pump: P.lead } : {}) }; s.tracks.splice(at, 0, t); }
    if (c) add('chords', chordTrack(), { inst: c[0], style: c[1], octave: c[2] || 0, rich }); if (x) add('extra', chordTrack(), { inst: x[0], style: x[1], octave: x[2] || 0, rich: Math.min(1, rich), when: x[3] }); if (b) add('bass', bassTrack(), { inst: b[0], style: b[1], octave: b[2] || 0 });
    const kit = B => { const t = beatTrack(s, four ? B : 'sixeight'); if (!four) t.inst = Catalog.BEATS.find(q => q.id === B).kit; return t; }; const d = pick(S.beat); if (d) add('beat', kit(d), {}); if (S.beat2 && four) add('beat2', kit(S.beat2), { room: 0.2 });
    s.style = { id, v, ...p }; if (!s.finish || !s.finish.mine) s.finish = { id: S.finish, amount: 0.8 }; if (S.space) s.space = S.space; else delete s.space; loops(s, S, v); if (long) lay(s);
  }, { join }); await idle(); if (song.now && song.now.style && song.now.style.id === id) balance(true); return took;
}
/* sounds that run all the way through, such as the crackle of a record */
function loops(s, S, v = 0) { const L = S.bits || []; for (const bit of L.length ? L[v % L.length] : []) for (let b = 0, n = bars(), w = Math.ceil(Catalog.bitInfo[bit].beats / s.beats); b < n; b += w) put(s, bit, b, 'style'); }
export function dropStyle() { change(s => { if (s.sections) flat(s); sweep(s, 'style'); s.tracks = s.tracks.filter(t => !ours(t)); for (const t of s.tracks) delete t.tuck; if (s.style) { s.bpm = s.style.was; if (s.style.k !== 1) recount(s, 1 / s.style.k); } delete s.style; delete s.space; s.tilt = 0; delete s.lush; if (!s.finish || !s.finish.mine) s.finish = { id: 'balanced', amount: 0.8 }; if (s.chordsAuto && s.chords.length) autoChords(s); }); }

/* ---------- balance ---------- */
const loud = new WeakMap(), heard = b => { if (!loud.has(b)) loud.set(b, Engine.lufs(Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)), b.sampleRate) - (b.numberOfChannels === 1 ? 3 : 0)); return loud.get(b); };      // a one-channel part is shared between two speakers
const NORMAL = { chords: -5, bass: -4, beat: -3, beat2: -5, extra: -9, lead: -5, tune: -4.5 };
/* measure every part the way people hear it, then set volume, place and space so the main tune stays on top */
export function balance(join, only) {
  const S = styleOf(), M = { ...NORMAL, ...(S && S.mix) }, own = song.now.tracks.filter(t => isTune(t) && !t.follow && audible(t)), top = own[0], level = t => { const st = stems.get(t.id); return st && st.buffer ? heard(st.buffer) : null; }, base = top && level(top) !== null ? level(top) + 20 * Math.log10(0.64 * 1.4) : -19; let side = 0;
  change(s => { for (const t of s.tracks) {
    const l = level(t); if (l === null || l < -60 || (only && t.id !== only)) continue; const role = t.role || (isTune(t) ? 'tune' : t.kind), main = top && t.id === top.id, goal = base + (main ? 0 : t.harmony ? M.tune - 2 : M[role] ?? -5); t.vol = clamp(Math.sqrt(Math.pow(10, (goal - l) / 20) / 1.4), 0.1, 1.2);
    t.pan = main || ['bass', 'beat', 'lead'].includes(role) ? 0 : role === 'chords' ? (['supersaw', 'airpad'].includes(t.inst) ? 0 : -0.2) : role === 'extra' ? 0.32 : role === 'beat2' ? -0.12 : [0.38, -0.38, 0.55, -0.55, 0.2, -0.2][side++ % 6];
    t.room = { chords: 0.3, extra: 0.42, bass: 0.03, beat: 0.09, beat2: 0.16, lead: 0.34, tune: main ? 0.26 : 0.34 }[role] ?? 0.25; const echo = S && S.echo || 0; if (main || role === 'extra' || role === 'lead') t.echo = echo * (main ? 1 : 0.8); if (role === 'chords' || role === 'extra') t.tuck = top ? 3 : 0;
  } }, join ? { join: true } : {});
}

/* ---------- a whole song ---------- */
/* Intro, build-up, drop, break, drop. The tune repeats; the band comes and goes around it. */
function lay(s) {
  const b = s.beats, G = Math.max(1, body()), sec = b * 60 / s.bpm, U = G * Math.ceil(4 / G), S = styleOf(), soft = S && S.soft, film = S && S.rises, fits = n => n * U * sec;
  const plan = fits(7) < 210 ? [['Intro', 1], ['Build-up', 1], ['Drop', 2], ['Break', 1], ['Drop', 2]] : fits(4) < 260 ? [['Intro', 1], ['Drop', 1], ['Break', 1], ['Drop', 1]] : [['Intro', 1], ['Drop', 1]], chill = S && S.group === 'Chill', name = n => (soft || film || chill ? { Drop: chill ? 'Full' : film ? 'Rise' : 'Full band', 'Build-up': 'Verse' } : {})[n] || n;
  let at = 0; s.sections = plan.map(([n, k]) => { const x = { name: name(n), what: n, at, n: k * U }; at += k * U; return x; }); const T = at, of = w => s.sections.filter(x => x.what === w).map(x => [x.at, x.at + x.n]), drops = of('Drop'), builds = of('Build-up'), quiet = soft || chill, up = builds.map(([x, y]) => [x, y - (quiet || film || U < 2 ? 0 : 1)]), breaks = [...of('Intro'), ...of('Break')], when = { drop: drops, all: [[0, T]], break: breaks };
  let lead = true; for (const t of s.tracks) {
    if (isTune(t)) { const e = every(t) / b, r = t.repeat || 1; t.once = r; if (firstBar(t) === 0 && Math.abs(r * e - G) < 0.01) t.repeat = Math.round(T / e); else { t.cycle = G * b; t.repeat = Math.round(T / G); } if (t.when) t.on = when[t.when]; else { if (!lead) t.on = [[plan.length > 2 ? U : 0, T]]; lead = false; } }
    else if (t.kind === 'beat') { t.on = t.role === 'beat2' ? drops : [...up, ...drops]; t.fill = U % t.bars === 0 && U <= 8 ? U : 4; }
    else if (t.kind === 'bass') t.on = quiet || film ? [...up, ...drops] : drops;
    else if (t.kind === 'chords') { t.on = t.when ? when[t.when] : [[0, T]]; if (!t.when || t.when === 'all') { t.dip = of('Intro').map(([x, y]) => [x, y, 0.72]); t.sweep = quiet ? of('Intro').map(([x, y]) => [x, y, 900, 5200]) : [...of('Intro').map(([x, y]) => [x, y, 700, 1800]), ...builds.map(([x, y]) => [x, y, 1800, 15000]), ...of('Break').map(([x, y]) => [x, y, 1500, 14000])]; } }
  }
  for (const [d] of drops) {
    if (chill) continue; if (soft) { if (d) put(s, 'drumfill', d - 1, 'song'); put(s, 'crash', d, 'song'); continue; }
    if (d >= 4) put(s, 'longrise', d - 4, 'song'); else if (d >= 2) put(s, 'rise', d - 2, 'song'); if (d >= 2 && !film) put(s, 'roll', d - 2, 'song'); if (d) put(s, 'suck', d - 1, 'song'); put(s, 'boom', d, 'song'); put(s, 'crash', d + U, 'song');
  }
  if (!chill) for (const [x] of of('Break')) put(s, soft ? 'crash' : 'whoosh', x, 'song'); if (!quiet) put(s, 'boom', T, 'song'); else if (soft && !chill) put(s, 'crash', T, 'song'); if (S) { sweep(s, 'style'); loops(s, S, s.style.v); }
}
export async function makeSong() { await idle(); change(s => { if (s.sections) flat(s); lay(s); }); }
export function makeShort() { change(s => { flat(s); const S = styleOf(); if (S) { sweep(s, 'style'); loops(s, S, s.style.v); } }); }
export function addBit(o, bar) { let id; change(s => { const t = bitsTrack(s); t.clips.push({ id: uid('bit'), at: bar * s.beats, ...o }); id = t.id; }); return id; }
