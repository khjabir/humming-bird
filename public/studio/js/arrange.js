/* Ready-made styles, balancing the parts, drops and effects, and turning one short tune into a whole song. */
/* global Catalog, Engine */
import { song, stems, change, idle, isTune, beatTrack, bassTrack, chordTrack, tuneTrack, bitsTrack, recount, autoChords, bars, body, every, firstBar, find } from './song.js';
import { audible } from './player.js';
import { uid } from './db.js';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, ours = t => t.by === 'style';
export const styleOf = () => song.now.style && Catalog.STYLES.find(s => s.id === song.now.style.id);
export const arranged = () => !!song.now.sections;
export const versions = S => Math.max(2, ...['beat', 'bass', 'chords', 'extra', 'lead'].map(k => (S[k] || []).length));
const put = (s, bit, bar, by) => bitsTrack(s).clips.push({ id: uid('bit'), bit, at: bar * s.beats, by });
const sweep = (s, ...by) => { const t = s.tracks.find(q => q.kind === 'bits'); if (!t) return; t.clips = t.clips.filter(k => !by.includes(k.by)); if (!t.clips.length) s.tracks = s.tracks.filter(q => q !== t); };

/* back to the short version */
export function flat(s) { sweep(s, 'song'); s.tracks = s.tracks.filter(t => t.by !== 'song'); for (const t of s.tracks) { for (const k of ['on', 'cycle', 'sweep', 'dip']) delete t[k]; if (t.once !== undefined) { t.repeat = t.once; delete t.once; } } delete s.sections; }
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
    const kit = B => { const t = beatTrack(s, four ? B : S.beat3 || 'sixeight'); if (!four) t.inst = Catalog.BEATS.find(q => q.id === B).kit; return t; }; const d = pick(S.beat); if (d) add('beat', kit(d), {}); if (S.beat2 && four) add('beat2', kit(S.beat2), { room: 0.2 });
    s.style = { id, v, ...p }; if (!s.finish || !s.finish.mine) s.finish = { id: S.finish, amount: 0.8 }; if (S.space) s.space = S.space; else delete s.space; loops(s, S, v); if (long) lay(s);
  }, { join }); await idle(); if (song.now && song.now.style && song.now.style.id === id) balance(true); return took;
}
/* sounds that run all the way through, such as the crackle of a record */
function loops(s, S, v = 0) { const L = S.bits || []; for (const bit of L.length ? L[v % L.length] : []) for (let b = 0, z = s.sections && s.sections[s.sections.length - 1], n = z ? z.at + z.n : bars(), w = Math.ceil(Catalog.bitInfo[bit].beats / s.beats); b < n; b += w) put(s, bit, b, 'style'); }
export function dropStyle() { change(s => { if (s.sections) flat(s); sweep(s, 'style'); s.tracks = s.tracks.filter(t => !ours(t)); for (const t of s.tracks) delete t.tuck; if (s.style) { s.bpm = s.style.was; if (s.style.k !== 1) recount(s, 1 / s.style.k); } delete s.style; delete s.space; s.tilt = 0; delete s.lush; if (!s.finish || !s.finish.mine) s.finish = { id: 'balanced', amount: 0.8 }; if (s.chordsAuto && s.chords.length) autoChords(s); }); }

/* ---------- balance ---------- */
const loud = new WeakMap(), heard = b => { if (!loud.has(b)) loud.set(b, Engine.lufs(Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)), b.sampleRate) - (b.numberOfChannels === 1 ? 3 : 0)); return loud.get(b); };      // a one-channel part is shared between two speakers
const NORMAL = { chords: -5, bass: -4, beat: -3, beat2: -5, extra: -9, lead: -5, tune: -4.5, solo: 0, again: 0, harm: -7, backing: -7.5 };
/* measure every part the way people hear it, then set volume, place and space so the main tune stays on top */
export function balance(join, only) {
  const S = styleOf(), M = { ...NORMAL, ...(S && S.mix) }; M.light = M.beat - 2; M.endchords = M.chords + 1.5; M.endbass = M.bass; const own = song.now.tracks.filter(t => isTune(t) && !t.follow && audible(t)), top = own[0], level = t => { const st = stems.get(t.id); return st && st.buffer ? heard(st.buffer) : null; }, base = top && level(top) !== null ? level(top) + 20 * Math.log10(0.64 * 1.4) : -19; let side = 0;
  change(s => { for (const t of s.tracks) {
    const l = level(t); if (l === null || l < -60 || (only && !(only === 'song' ? t.by === 'song' : t.id === only))) continue; const role = t.role || (isTune(t) ? 'tune' : t.kind), main = top && t.id === top.id, goal = base + (main ? 0 : t.harmony && !t.role ? M.tune - 2 : M[role] ?? -5); t.vol = clamp(Math.sqrt(Math.pow(10, (goal - l) / 20) / 1.4), 0.1, 1.2);
    t.pan = main || ['bass', 'beat', 'lead', 'solo', 'again', 'light', 'endbass'].includes(role) ? 0 : role === 'chords' ? (['supersaw', 'airpad'].includes(t.inst) ? 0 : -0.2) : role === 'extra' ? 0.32 : role === 'beat2' ? -0.12 : role === 'backing' ? (t.harmony > 0 ? 0.5 : -0.5) : role === 'harm' ? 0.3 : [0.38, -0.38, 0.55, -0.55, 0.2, -0.2][side++ % 6];
    t.room = { chords: 0.3, extra: 0.42, bass: 0.03, beat: 0.09, beat2: 0.16, lead: 0.34, solo: 0.32, again: 0.26, harm: 0.4, backing: 0.42, light: 0.09, endchords: 0.42, endbass: 0.05, tune: main ? 0.26 : 0.34 }[role] ?? 0.25; const echo = S && S.echo || 0; if (main || ['extra', 'lead', 'solo', 'again'].includes(role)) t.echo = echo * (main ? 1 : 0.8); if (role === 'chords' || role === 'extra') t.tuck = top ? 3 : 0;
  } }, join ? { join: true } : {});
}

/* ---------- a whole song ---------- */
/* Intro, build-up, drop, break, drop. The tune repeats; the band comes and goes around it. */
function lay(s) {
  const b = s.beats, G = Math.max(1, body()), sec = b * 60 / s.bpm, U = G * Math.ceil(4 / G), S = styleOf(), soft = S && S.soft, film = S && S.rises, fits = n => n * U * sec;
  const plan = fits(7) < 210 ? [['Intro', 1], ['Build-up', 1], ['Drop', 2], ['Break', 1], ['Drop', 2]] : fits(4) < 260 ? [['Intro', 1], ['Drop', 1], ['Break', 1], ['Drop', 1]] : [['Intro', 1], ['Drop', 1]], chill = S && S.group === 'Chill', name = n => ({ Break: 'Solo', ...(soft || film || chill ? { Drop: chill ? 'Full' : film ? 'Rise' : 'Chorus', 'Build-up': 'Verse' } : {}) })[n] || n;
  let at = 0; s.sections = plan.map(([n, k]) => { const x = { name: name(n), what: n, at, n: k * U }; at += k * U; return x; }); const T = at, of = w => s.sections.filter(x => x.what === w).map(x => [x.at, x.at + x.n]), drops = of('Drop'), builds = of('Build-up'), quiet = soft || chill, up = builds.map(([x, y]) => [x, y - (quiet || film || U < 2 ? 0 : 1)]), breaks = [...of('Intro'), ...of('Break')], when = { drop: drops, all: [[0, T]], break: breaks };
  let lead = true; for (const t of s.tracks) {
    if (isTune(t)) { const e = every(t) / b, r = t.repeat || 1; t.once = r; if (firstBar(t) === 0 && Math.abs(r * e - G) < 0.01) t.repeat = Math.round(T / e); else { t.cycle = G * b; t.repeat = Math.round(T / G); } if (t.when) t.on = when[t.when]; else { if (!lead) t.on = [[plan.length > 2 ? U : 0, T]]; lead = false; } }
    else if (t.kind === 'beat') { t.on = t.role === 'beat2' ? drops : [...up, ...drops]; t.fill = U % t.bars === 0 && U <= 8 ? U : 4; }
    else if (t.kind === 'bass') t.on = quiet || film ? [...up, ...drops] : drops;
    else if (t.kind === 'chords') { t.on = t.when ? when[t.when] : [[0, T]]; if (!t.when || t.when === 'all') { t.dip = of('Intro').map(([x, y]) => [x, y, 0.72]); t.sweep = quiet ? of('Intro').map(([x, y]) => [x, y, 900, 5200]) : [...of('Intro').map(([x, y]) => [x, y, 700, 1800]), ...builds.map(([x, y]) => [x, y, 1800, 15000]), ...of('Break').map(([x, y]) => [x, y, 1500, 14000])]; } }
  }
  develop(s, { U, T, b, drops, builds, breaks: of('Break'), up, sec, S });
  for (const [d] of drops) {
    if (chill) continue; if (soft) { if (d) put(s, 'drumfill', d - 1, 'song'); put(s, 'crash', d, 'song'); continue; }
    if (d >= 4) put(s, 'longrise', d - 4, 'song'); else if (d >= 2) put(s, 'rise', d - 2, 'song'); if (d >= 2 && !film) put(s, 'roll', d - 2, 'song'); if (d) put(s, 'suck', d - 1, 'song'); put(s, 'boom', d, 'song'); put(s, 'crash', d + U, 'song');
  }
  if (!chill) for (const [x] of of('Break')) put(s, soft ? 'crash' : 'whoosh', x, 'song'); if (!quiet) put(s, 'boom', T, 'song'); else if (!chill) put(s, 'crash', T, 'song'); if (S) { sweep(s, 'style'); loops(s, S, s.style.v); }
}
/* A song that only repeats gets dull. So the band holds back in the verse, someone else takes the tune when it breaks down,
   the last round has harmony and small variations, and the song ends on its home chord instead of just stopping. */
const minus = (a, cut) => cut.reduce((L, [x, y]) => L.flatMap(([p, q]) => [[p, Math.min(q, x)], [Math.max(p, y), q]].filter(([m, n]) => n > m)), a);
function develop(s, { U, T, b, drops, builds, breaks, up, sec, S }) {
  const own = s.tracks.filter(t => isTune(t) && !t.follow && !t.harmony), top = own[0], add = (from, o) => { const t = { ...JSON.parse(JSON.stringify(from)), name: '', mute: !!from.mute, solo: false, by: 'song', ...o, id: uid(from.kind) }; for (const k of ['pump', 'when', 'dip', 'sweep', 'tuck'].filter(k => !(k in o))) delete t[k]; s.tracks.splice(s.tracks.indexOf(from) + 1, 0, t); return t; }, end = drops[drops.length - 1];
  if (top) {
    const all = [[0, T]], used = s.tracks.map(t => t.inst), P = (S && S.solo) || ['violin', 'flute', 'piano', 'cello', 'nylonguitar'], solo = P.find(i => !used.includes(i)) || P.find(i => i !== top.inst) || 'violin', last = [end[1] - U, end[1]], sings = top.inst === 'voice', doubled = s.tracks.some(t => t.role === 'lead' && t.follow === top.id); let mine = all;
    if (end[1] - end[0] >= U) add(top, { follow: top.id, role: 'harm', harmony: 2, on: [end] });
    if (!sings && !doubled && end[1] - end[0] > U) { mine = minus(mine, [last]); add(top, { follow: top.id, role: 'again', vary: 1, on: [last] }); }
    if (breaks.length) { mine = minus(mine, breaks); add(top, { follow: top.id, role: 'solo', inst: solo, octave: 0, expression: 0.4, vary: 2, on: breaks, ...(sings ? { correct: 0.7 } : {}) }); for (const t of own.slice(1)) if (t.on) t.on = minus(t.on, breaks); }
    if (mine !== all) top.on = mine; if (builds.length) top.dip = builds.map(([x, y]) => [x, y, 0.86]);
  }
  const drum = s.tracks.find(t => t.kind === 'beat' && t.role !== 'beat2'); if (drum && builds.length) { add(drum, { role: 'light', busy: 0.2, on: up, fill: drum.fill, late: drum.late }); drum.on = drops; }
  const E = sec < 2.6 ? 2 : 1, ch = s.tracks.find(t => t.kind === 'chords' && (!t.role || t.role === 'chords')), bs = s.tracks.find(t => t.kind === 'bass' && t.by !== 'song'); if (ch) add(ch, { role: 'endchords', last: E, start: T * b, on: [[T, T + E]] }); if (bs) add(bs, { role: 'endbass', last: E, start: T * b, on: [[T, T + E]] }); if (ch || bs) s.sections.push({ name: 'Ending', what: 'Ending', at: T, n: E });
}
export async function makeSong() { await idle(); change(s => { if (s.sections) flat(s); lay(s); }); await idle(); if (arranged()) balance(true, 'song'); }
/* three styles that suit this tune's speed, as different from each other as possible. `n` steps on to the next three */
export function ideas(n = 0) {
  const s = song.now, far = S => { const mid = Math.sqrt(S.bpm[0] * S.bpm[1]); return Math.min(...[0.5, 1, 2].map(k => Math.abs(Math.log(s.bpm * k / mid)))); }, by = {}; for (const S of [...Catalog.STYLES].sort((a, b) => far(a) - far(b))) (by[S.group] = by[S.group] || []).push(S); const G = ['Chill', 'Indian', 'Dance', 'Bands and film'], pickOf = (g, i) => by[g][i % by[g].length];
  return n % 2 ? [pickOf(G[1], n), pickOf(G[3], (n - 1) / 2), pickOf(G[2], n)] : [pickOf(G[0], n / 2), pickOf(G[1], n), pickOf(G[2], n)];
}
/* two more of you, a third above and a third below, softer and to the sides */
export const backing = id => song.now.tracks.filter(t => t.role === 'backing' && t.follow === id);
export async function backers(id) { if (backing(id).length) { change(s => { s.tracks = s.tracks.filter(t => !(t.role === 'backing' && t.follow === id)); }); return false; } change(s => { const o = find(id), at = s.tracks.indexOf(o) + 1; s.tracks.splice(at, 0, ...[2, -2].map((h, i) => ({ ...JSON.parse(JSON.stringify(o)), id: uid('tune'), name: '', follow: id, role: 'backing', harmony: h, vol: o.vol * 0.55, pan: i ? -0.5 : 0.5, room: 0.42, correct: Math.max(0.7, o.correct), mute: false, solo: false }))); }); await idle(); if (find(id)) for (const t of backing(id)) balance(true, t.id); return true; }
export function makeShort() { change(s => { flat(s); const S = styleOf(); if (S) { sweep(s, 'style'); loops(s, S, s.style.v); } }); }
export function addBit(o, bar) { let id; change(s => { const t = bitsTrack(s); t.clips.push({ id: uid('bit'), at: bar * s.beats, ...o }); id = t.id; }); return id; }
