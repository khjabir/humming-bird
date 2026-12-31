/* Ready-made styles, balancing the parts, drops and effects, and turning one short tune into a whole song. */
/* global Catalog, Engine */
import { song, leadOf, stems, change, idle, isTune, beatTrack, bassTrack, chordTrack, tuneTrack, bitsTrack, recount, autoChords, bars, body, every, firstBar, find, spb, heard as notesOf } from './song.js';
import { audible } from './player.js';
import { uid } from './db.js';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, ours = t => t.by === 'style';
export const styleOf = () => song.now.style && Catalog.STYLES.find(s => s.id === song.now.style.id);
export const arranged = () => !!song.now.sections;
export const versions = S => Math.max(2, ...['beat', 'bass', 'chords', 'extra', 'lead'].map(k => (S[k] || []).length));
const put = (s, bit, bar, by) => bitsTrack(s).clips.push({ id: uid('bit'), bit, at: bar * s.beats, by });
const sweep = (s, ...by) => { const t = s.tracks.find(q => q.kind === 'bits'); if (!t) return; t.clips = t.clips.filter(k => !by.includes(k.by)); if (!t.clips.length) s.tracks = s.tracks.filter(q => q !== t); };

/* back to the short version */
export function flat(s) { sweep(s, 'song'); s.tracks = s.tracks.filter(t => t.by !== 'song'); for (const t of s.tracks) { if (t.home !== undefined) t.start = t.home; for (const k of ['on', 'cycle', 'sweep', 'dip', 'home', 'spots', 'cut']) delete t[k]; if (t.once !== undefined) { t.repeat = t.once; delete t.once; } } delete s.sections; delete s.form; }
/* the speed a style likes. Counting twice or half as fast changes nothing you hear; after that it moves by an eighth at most, and never if you set the tempo yourself */
function pace(s, [lo, hi]) {
  if (s.style) { s.bpm = s.style.was; if (s.style.k !== 1) recount(s, 1 / s.style.k); }
  const mid = Math.sqrt(lo * hi), k = [1, 0.5, 2].filter(k => s.bpm * k >= 40 && s.bpm * k <= 220).reduce((a, b) => Math.abs(Math.log(s.bpm * b / mid)) < Math.abs(Math.log(s.bpm * a / mid)) - 0.05 ? b : a), any = s.tracks.some(isTune); if (k !== 1) recount(s, k);
  const was = s.bpm; if (s.chordsAuto || !s.chords.length) autoChords(s); if (s.tempoAuto) s.bpm = Math.round(any ? clamp(clamp(was, lo, hi), was / 1.125, was * 1.125) : mid); return { k, was };
}
/* `v` is the version. Returns how many of your own parts it replaced */
export async function applyStyle(id, v = 0, join = false) { await idle(); const took = change(s => dress(s, id, v), { join }); await idle(); if (song.now && song.now.style && song.now.style.id === id) balance(true); return took; }
function dress(s, id, v, whole) {
    const S = Catalog.STYLES.find(x => x.id === id), pick = L => L && L.length ? L[v % L.length] : null; let took = 0;
    const long = !!s.sections; if (long) flat(s); sweep(s, 'style'); const first = !s.style, n = s.tracks.length; s.tracks = s.tracks.filter(t => !ours(t) && !(first && ['beat', 'chords', 'bass'].includes(t.kind))); took = first ? n - s.tracks.length : 0; s.tilt = v % 3; s.lush = S.rich || 0;
    const p = pace(s, S.bpm), four = s.beats === 4, P = S.pump || {}, tune = s.tracks.find(t => isTune(t) && !t.follow), add = (role, t, o) => s.tracks.push({ ...t, feel: S.feel || 0, ...(S.late ? { late: S.late } : {}), ...o, by: 'style', role, ...(P[role] ? { pump: P[role] } : {}) });
    const c = pick(S.chords), b = pick(S.bass), x = pick(S.extra), l = pick(S.lead), rich = S.rich || 0;
    if (l && tune) { const at = s.tracks.indexOf(tune) + 1, t = { ...tuneTrack(s, tune.take, { ...JSON.parse(JSON.stringify(tune)), id: uid('tune') }), inst: l[0], octave: (tune.octave || 0) + l[1], name: '', by: 'style', role: 'lead', when: l[2], follow: tune.id, mute: false, solo: false, pan: 0, ...(P.lead ? { pump: P.lead } : {}) }; s.tracks.splice(at, 0, t); }
    if (c) add('chords', chordTrack(), { inst: c[0], style: c[1], octave: c[2] || 0, rich }); if (x) add('extra', chordTrack(), { inst: x[0], style: x[1], octave: x[2] || 0, rich: Math.min(1, rich), when: x[3] }); if (b) add('bass', bassTrack(), { inst: b[0], style: b[1], octave: b[2] || 0 });
    const kit = B => { const t = beatTrack(s, four ? B : S.beat3 || 'sixeight'); if (!four) t.inst = Catalog.BEATS.find(q => q.id === B).kit; return t; }; const d = pick(S.beat); if (d) add('beat', kit(d), {}); if (S.beat2 && four) add('beat2', kit(S.beat2), { room: 0.2 });
    s.style = { id, v, ...p }; if (!s.finish || !s.finish.mine) s.finish = { id: S.finish, amount: 0.8 }; if (S.space) s.space = S.space; else delete s.space; if (long || whole) lay(s); else loops(s, S, v); return took;
}
/* sounds that run all the way through, such as the crackle of a record */
function loops(s, S, v = 0) { const L = S.bits || []; for (const bit of L.length ? L[v % L.length] : []) for (let b = 0, z = s.sections && s.sections[s.sections.length - 1], n = z ? z.at + z.n : bars(), w = Math.ceil(Catalog.bitInfo[bit].beats / s.beats); b < n; b += w) put(s, bit, b, 'style'); }
export function dropStyle() { change(s => { if (s.sections) flat(s); sweep(s, 'style'); s.tracks = s.tracks.filter(t => !ours(t)); for (const t of s.tracks) delete t.tuck; if (s.style) { s.bpm = s.style.was; if (s.style.k !== 1) recount(s, 1 / s.style.k); } delete s.style; delete s.space; s.tilt = 0; delete s.lush; if (!s.finish || !s.finish.mine) s.finish = { id: 'balanced', amount: 0.8 }; if (s.chordsAuto && s.chords.length) autoChords(s); }); }

/* ---------- balance ---------- */
const loud = new WeakMap(), heard = b => { if (!loud.has(b)) loud.set(b, Engine.lufs(Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)), b.sampleRate) - (b.numberOfChannels === 1 ? 3 : 0)); return loud.get(b); };      // a one-channel part is shared between two speakers
const NORMAL = { chords: -5, bass: -4, beat: -3, beat2: -5, extra: -9, lead: -5, tune: -4.5, hook: -1, answer: -8.5, solo: 0, again: 0, harm: -7, backing: -7.5 };
/* measure every part the way people hear it, then set volume, place and space so the main tune stays on top */
export function balance(join, only) {
  const S = styleOf(), M = { ...NORMAL, ...(S && S.mix) }; M.light = M.beat - 2; M.endchords = M.chords + 1.5; M.endbass = M.bass; const own = song.now.tracks.filter(t => isTune(t) && !t.follow && audible(t)), top = own[0], level = t => { const st = stems.get(t.id); return st && st.buffer ? heard(st.buffer) : null; }, base = top && level(top) !== null ? level(top) + 20 * Math.log10(0.64 * 1.4) : -19; let side = 0; const under = top && top.inst === 'voice' ? 1.6 : 0, BAND = ['chords', 'extra', 'bass', 'beat', 'beat2', 'light', 'endchords', 'endbass', 'lead'];          // words need a little more room than an instrument does
  change(s => { for (const t of s.tracks) {
    const l = level(t), twin = t.role === 'again' && top && t.inst === top.inst && !t.vary; if (l === null || l < -60 || (only && !(only === 'song' ? t.by === 'song' : t.id === only))) continue; const role = t.role || (isTune(t) ? 'tune' : t.kind), main = top && t.id === top.id, goal = twin ? null : base + (main ? 0 : t.harmony && !t.role ? M.tune - 2 : (M[role] ?? -5) - (BAND.includes(role) ? under : 0)); t.vol = twin ? top.vol : clamp(Math.sqrt(Math.pow(10, (goal - l) / 20) / 1.4), 0.1, 1.2);          // the same singer again is as loud as before
    t.pan = main || ['bass', 'beat', 'lead', 'hook', 'solo', 'again', 'light', 'endbass'].includes(role) ? 0 : role === 'answer' ? -0.35 : role === 'chords' ? (['supersaw', 'airpad'].includes(t.inst) ? 0 : -0.2) : role === 'extra' ? 0.32 : role === 'beat2' ? -0.12 : role === 'backing' ? (t.harmony > 0 ? 0.5 : -0.5) : role === 'harm' ? 0.3 : [0.38, -0.38, 0.55, -0.55, 0.2, -0.2][side++ % 6];
    t.room = { chords: 0.3, extra: 0.42, bass: 0.03, beat: 0.09, beat2: 0.16, lead: 0.34, hook: 0.36, answer: 0.45, solo: 0.32, again: 0.26, harm: 0.4, backing: 0.42, light: 0.09, endchords: 0.42, endbass: 0.05, tune: main ? 0.26 : 0.34 }[role] ?? 0.25; const echo = S && S.echo || 0; if (main || ['extra', 'lead', 'hook', 'answer', 'solo', 'again'].includes(role)) t.echo = echo * (main ? 1 : 0.8); if (role === 'chords' || role === 'extra') t.tuck = top ? 3 : 0;
  } }, join ? { join: true } : {});
}

/* ---------- a whole song ---------- */
/* Intro, build-up, drop, break, drop. The tune repeats; the band comes and goes around it. */
function lay(s) {
  const F = form(s); if (F) return compose(s, F);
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
/* ---------- a song built around one singer ----------
   First, what was sung: every note in beats from bar one, how many bars it makes, and, when it is long enough, which part is the chorus. */
function form(s) {
  const own = s.tracks.filter(t => isTune(t) && !t.follow); if (own.length !== 1) return null; const top = own[0], all = notesOf(top); if (all.length < 4) return null;
  const b = s.beats, k0 = top.map ? Math.round((top.start + top.down) / b) : firstBar(top), D = k0 * b - top.start, notes = all.map(n => ({ p: n.t - D, d: n.d, m: n.midi, v: n.vel ?? 0.7 })).sort((x, y) => x.p - y.p), end = Math.max(...notes.map(n => n.p + n.d));
  let N = Math.max(1, Math.ceil((end - 0.35) / b)); if (N > 1 && N % 2) N++; if (N === 1) N = 2; const pick = Math.max(0, -notes[0].p);
  /* a phrase that starts just before the bar belongs to that bar */
  const early = a => { if (a <= 0) return pick > 0.12 ? pick + 0.12 : 0.02; const B = a * b; let i = notes.findIndex(n => n.p >= B - 0.13); if (i < 0) return 0.05; while (i > 0 && notes[i - 1].p > B - b * 0.6 && notes[i].p - notes[i - 1].p - notes[i - 1].d < 0.3) i--; const g = i ? notes[i].p - notes[i - 1].p - notes[i - 1].d : 1; return notes[i].p < B - 0.13 && g >= 0.3 ? B - notes[i].p + Math.min(0.12, g / 2) : 0.05; };
  /* A long take is a whole song already: verses and choruses, in the singer's own order. The chorus is the stretch that comes back, sits higher, is sung stronger and starts after a breath */
  let chorus = null, tops = null; if (N >= 24 && N * b * spb() > 50) {
    const at = Array.from({ length: N * b }, (_, i) => { const n = notes.find(n => n.p <= i + 0.3 && n.p + n.d > i + 0.1); return n ? n.m : null; }), z = v => { const g = v.filter(x => x !== null), m = g.reduce((x, y) => x + y, 0) / (g.length || 1), d = Math.sqrt(g.reduce((x, y) => x + (y - m) ** 2, 0) / (g.length || 1)) || 1; return v.map(y => y === null ? 0 : (y - m) / d); };
    const each = f => z(Array.from({ length: N }, (_, i) => { const l = notes.filter(n => n.p >= i * b - 0.3 && n.p < (i + 1) * b - 0.3), w = l.reduce((x, n) => x + n.d, 0); return w ? l.reduce((x, n) => x + f(n) * n.d, 0) / w : null; })), hi = each(n => n.m), lo = each(n => n.v), mean = (v, x, n) => v.slice(x, x + n).reduce((p, q) => p + q, 0) / n, rest = x => { const i = notes.findIndex(n => n.p >= x * b - b * 0.6); return i > 0 ? Math.min(1, Math.max(0, notes[i].p - notes[i - 1].p - notes[i - 1].d)) : 0; };
    const like = (x, y, n) => { let c = 0, k = 0; for (let i = 0; i < n * b; i++) { const p = at[x * b + i], q = at[y * b + i]; if (p !== null && q !== null && p !== undefined && q !== undefined) { k++; if (Math.abs(p - q) < 1.1) c++; } } return k > n * b * 0.4 ? c / k : 0; };
    const backs = (x, n) => { const o = []; for (let y = 0; y + n <= N; y++) if (Math.abs(y - x) >= n) { const v = like(x, y, n); if (v > 0.66) o.push([v, y]); } o.sort((p, q) => q[0] - p[0]); const keep = []; for (const [, y] of o) if (keep.every(k => Math.abs(k - y) >= n)) keep.push(y); return keep; };
    const find = (from, to, again) => { let best = null; for (let x = from; x < to; x++) for (const n of [8, 12, 16]) { if (x + n > to || n > N / 2.5) continue; const r = again ? backs(x, n) : [], v = 0.9 * mean(hi, x, n) + 0.6 * mean(lo, x, n) + 0.45 * Math.min(3, r.length) + 0.5 * rest(x) + 0.25 * (x + n >= N ? 1 : rest(x + n)) + (n === 8 ? 0.15 : 0); if (!best || v > best.v) best = { v, x, n, r }; } return best; };
    const B = find(4, N, true); if (B) { chorus = [B.x, B.x + B.n]; tops = [B.x, ...B.r].filter(x => !x || x >= 4).map(x => [x, x + B.n]).sort((p, q) => p[0] - q[0]); for (let go = true; go;) { go = false; let x = 0; for (const [p, q] of [...tops, [N, N]]) { if (p - x > 24) { const m = find(x + 8, p - 4, false); if (m) { tops.push([m.x, m.x + m.n]); tops.sort((u, v) => u[0] - v[0]); go = true; break; } } x = q; } } }
  } else if (N >= 12 && N * b * spb() > 23) {
    const cuts = []; for (let a = 0; a < N; a += 4) cuts.push(a); if (cuts.length > 1 && N - cuts[cuts.length - 1] < 3) cuts.pop(); const L = cuts.map((a, i) => [a, cuts[i + 1] ?? N]), of = ([a, z]) => notes.filter(n => n.p >= a * b - 0.3 && n.p < z * b - 0.3), sum = (l, f) => l.reduce((x, n) => x + f(n) * n.d, 0) / (l.reduce((x, n) => x + n.d, 0) || 1);
    const line = ([a, z]) => Array.from({ length: (z - a) * b }, (_, i) => { const n = notes.find(n => n.p <= a * b + i + 0.3 && n.p + n.d > a * b + i + 0.1); return n ? n.m : null; }), lines = L.map(line), same = (x, y) => { let c = 0, k = 0; x.forEach((v, i) => { if (v !== null && y[i] !== undefined && y[i] !== null) { k++; if (Math.abs(v - y[i]) < 1.1) c++; } }); return k > 4 ? c / k : 0; };
    const z = v => { const m = v.reduce((x, y) => x + y, 0) / v.length, d = Math.sqrt(v.reduce((x, y) => x + (y - m) ** 2, 0) / v.length) || 1; return v.map(y => (y - m) / d); }, hi = z(L.map(x => sum(of(x), n => n.m))), lo = z(L.map(x => sum(of(x), n => n.v))), rep = L.map((_, i) => lines.reduce((c, l, j) => c + (j !== i && same(lines[i], l) > 0.6 ? 1 : 0), 0)), score = L.map((_, i) => 0.6 * hi[i] + 0.4 * lo[i] + 0.25 * Math.min(2, rep[i]));
    let best = null; for (let i = 1; i < L.length; i++) for (let n = 1; n <= 4 && i + n <= L.length; n++) { const v = score.slice(i, i + n).reduce((x, y) => x + y, 0) / n + (n === 2 ? 0.35 : n === 1 ? 0 : 0.15) + (i + n === L.length ? 0.15 : 0); if (!best || v > best.v) best = { v, a: L[i][0], z: L[i + n - 1][1] }; } chorus = [best.a, best.z];
  }
  return { top, D, k0, N, pick, end, notes, early, chorus, tops: tops || (chorus ? [chorus] : null) };
}
/* Then the band. An instrument opens with the end of your tune, you sing the verse with the band holding back, the chorus brings everyone in,
   another instrument answers where you rest and takes a turn on its own, the last chorus has harmony, and it ends on the home chord. */
function compose(s, F) {
  const { top, D, k0, N, early, chorus, tops } = F, b = s.beats, bar = b * 60 / s.bpm, S = styleOf(), soft = S && S.soft, film = S && S.rises, chill = S && S.group === 'Chill', quiet = soft || chill, gentle = chill || S && (WANTS[S.id] || [1])[0] < 0.35, sings = top.inst === 'voice', I = Math.min(N, bar * 4 > 13 ? 2 : 4);
  const word = n => ({ Break: 'Solo', ...(soft || film || chill || sings ? { Drop: 'Chorus', 'Build-up': 'Verse' } : {}) })[n] || n, U = N * Math.ceil(4 / N);
  /* the take from start to end: its choruses, and verses between them no longer than sixteen bars at a time */
  const sung_ = () => { const o = []; let x = 0; for (const [p, q] of [...tops, [N, N]]) { const g = p - x, c = Math.ceil(g / 16); for (let i = 0, y = x; i < c; i++) { const n = i === c - 1 ? p - y : Math.ceil(g / c / 4) * 4; if (n > 0) o.push(['Build-up', n, 'top', y]); y += n; } if (q > p) o.push(['Drop', q - p, 'top', p]); x = q; } return o; };
  let plan; if (chorus) { const [a, z] = chorus, n = z - a; plan = [['Intro', I, 'hook', Math.max(0, z - I)], ...sung_(), ['Break', Math.min(8, n), 'solo', a], ['Drop', n, 'again', a]]; }
  else { const long = (I + 7 * U) * bar < 205 ? 2 : 1; plan = [['Intro', I, 'hook', N - I], ['Build-up', U, 'top', 0], ['Drop', U * long, 'top', 0], ...((I + (3 + 2 * long) * U) * bar < 250 ? [['Break', U, 'solo', 0], ['Drop', U * long, 'top', 0]] : [])]; }
  let at = 0; const seq = []; s.sections = plan.map(([w, n, who, a]) => { const x = { name: word(w), what: w, at, n }; for (let i = 0; i < n; i++) seq.push(k0 + (a + i) % N); seq.who = [...(seq.who || []), { w, who, a, at, n }]; at += n; return x; }); const T = at, W = seq.who, of = w => s.sections.filter(x => x.what === w).map(x => [x.at, x.at + x.n]), drops = of('Drop'), builds = of('Build-up'), solos = of('Break'), last = drops[drops.length - 1];
  const E = bar < 2.6 ? 2 : 1; for (let i = 0; i < E; i++) seq.push(k0); s.form = { n: k0 + N, at: seq }; if (s.chordsAuto || s.chords.length < k0 + 1) autoChords(s);
  /* parts of the take, each at its own place in the song */
  const rounds = who => W.filter(x => x.who === who).flatMap(x => Array.from({ length: Math.ceil(x.n / N) }, (_, i) => x.at + i * N)), mine = s.tracks.indexOf(top) + 1;
  const piece = (o, a, z, places) => { const pk = places[0] === 0 ? 0.02 : early(a), c0 = Math.max(0, D + a * b - pk), c1 = z >= N ? D + Math.max(F.end, N * b - 0.5) + 0.3 : D + z * b - early(z), start = places[0] * b - (D + a * b - c0); return { ...o, cut: [+c0.toFixed(4), +c1.toFixed(4)], start, span: c1 - c0, spots: places.map(p => (p - places[0]) * b), repeat: 1 }; };
  const part = (role, a, z, places, o) => { const t = piece({ ...JSON.parse(JSON.stringify(top)), id: uid('tune'), name: '', mute: false, solo: false, by: 'song', role, follow: top.id, harmony: 0, ...o }, a, z, places); for (const k of ['pump', 'on', 'dip', 'sweep', 'home', 'in', 'out', 'once']) delete t[k]; s.tracks.splice(mine, 0, t); return t; };
  const used = s.tracks.map(t => t.inst), P = (S && S.solo) || ['violin', 'flute', 'piano'], free = P.filter(i => !used.includes(i)), solo = free[0] || P.find(i => i !== top.inst) || 'violin', hook = free[1] || P.find(i => i !== solo && i !== top.inst) || solo, lift = { expression: 0.4, octave: 0, correct: Math.max(0.7, top.correct), polish: undefined, clean: undefined };
  top.home = top.start; top.once = top.repeat || 1; top.repeat = 1; const places = chorus ? [W.find(x => x.who === 'top').at] : rounds('top'), firstDrop = drops[0][0]; let sung = places;
  if (!sings && !chorus && last[1] - last[0] >= U && places.length > 2) { const x = last[1] - N; sung = places.filter(p => p !== x); part('again', 0, N, [x], { vary: 1 }); }
  top.start = sung[0] * b - D; top.spots = sung.map(p => (p - sung[0]) * b);
  const A = chorus ? chorus : [0, N], ends = chorus ? [last[0]] : rounds('top').filter(p => p >= last[0]); if (chorus) part('again', A[0], A[1], [last[0]], sings ? {} : { vary: 1 });
  if (sings) for (const [h, pan] of [[2, 0.5], [-2, -0.5]]) part('backing', A[0], A[1], ends, { harmony: h, pan, correct: Math.max(0.75, top.correct) }); else part('harm', A[0], A[1], ends, { harmony: 2 });
  if (solos.length) { const x = W.find(v => v.who === 'solo'); part('solo', x.a, Math.min(N, x.a + x.n), Array.from({ length: Math.ceil(x.n / N) }, (_, i) => x.at + i * N), { inst: solo, vary: 2, ...lift }); }
  { const x = W[0]; part('hook', x.a, x.a + x.n, [0], { inst: hook, ...lift }); }
  for (const t of s.tracks) if (isTune(t) && t.by === 'style' && t.follow === top.id) Object.assign(t, piece({}, A[0], A[1], chorus ? W.filter(x => x.w === 'Drop' && x.a === A[0] && x.n === A[1] - A[0]).map(x => x.at) : rounds('top').filter(p => p >= firstDrop)));
  const plucks = ['piano', 'nylonguitar', 'epiano', 'vibraphone', 'kalimba', 'harp', 'sitar', 'steelguitar', 'zither'], taken = s.tracks.map(t => t.inst), reply = (S && S.group === 'Indian' ? ['sitar', 'veena', 'nylonguitar', 'zither'] : S && S.group === 'Dance' ? ['kalimba', 'synthpluck', 'piano', 'vibraphone'] : plucks).find(i => !taken.includes(i)) || 'vibraphone';
  /* the band around it */
  const step = Math.min(U, chorus ? 4 : 8), up = builds.map(([x, y]) => [x, y - (quiet || film || y - x < 4 ? 0 : 1)]), rise = builds.flatMap(([x, y]) => y - x > 8 ? [[x, y - 4, 2600, 3600], [y - 4, y, 3600, 15000]] : [[x, y, 1800, 15000]]), when = { drop: drops, all: [[0, T]], break: [...of('Intro'), ...solos] };
  for (const t of s.tracks) {
    if (t.kind === 'beat') { t.on = t.role === 'beat2' ? drops : drops; t.fill = t.bars && step % t.bars === 0 ? step : 4; if (t.role !== 'beat2' && t.by !== 'song') t.wasBeat = 1; }
    else if (t.kind === 'bass') t.on = quiet || film ? [...up, ...drops] : [...builds.filter(([x, y]) => y - x >= 8).map(([x, y]) => [x + Math.floor((y - x) / 8) * 4, y - 1]), ...drops];
    else if (t.kind === 'chords') { t.on = t.when ? when[t.when] : [[0, T]]; if (!t.when || t.when === 'all') { t.dip = [[0, I, 0.72]]; t.sweep = quiet || sings && !(S && S.group === 'Dance') ? [[0, I, 900, 5200]] : [[0, I, 700, 1800], ...rise, ...solos.map(([x, y]) => [x, y, 1500, 14000])]; } }
  }
  const drum = s.tracks.find(t => t.wasBeat); if (drum) { delete drum.wasBeat; if (builds.length) { const c = { ...JSON.parse(JSON.stringify(drum)), id: uid('beat'), name: '', by: 'song', role: 'light', busy: 0.2, on: up, solo: false }; delete c.pump; s.tracks.splice(s.tracks.indexOf(drum) + 1, 0, c); } } for (const t of s.tracks) delete t.wasBeat;
  const ch = s.tracks.find(t => t.kind === 'chords' && (!t.role || t.role === 'chords')), bs = s.tracks.find(t => t.kind === 'bass'), tail = (t, role) => { const c = { ...JSON.parse(JSON.stringify(t)), id: uid(t.kind), name: '', by: 'song', solo: false, role, last: E, start: T * b, on: [[T, T + E]] }; for (const k of ['pump', 'when', 'dip', 'sweep', 'tuck']) delete c[k]; s.tracks.splice(s.tracks.indexOf(t) + 1, 0, c); };
  if (ch) s.tracks.splice(s.tracks.indexOf(ch) + 1, 0, { ...chordTrack(), by: 'song', role: 'answer', inst: reply, style: 'answer', feel: 0, on: W.filter(x => x.who !== 'hook' && x.who !== 'solo').map((x, i) => [x.at + (i ? 0 : Math.min(4, Math.floor(x.n / 2))), x.at + x.n]) });
  if (ch) tail(ch, 'endchords'); if (bs) tail(bs, 'endbass'); s.sections.push({ name: 'Ending', what: 'Ending', at: T, n: E }); if (builds.length && !sings) top.dip = builds.map(([x, y]) => [x, y, 0.86]);
  for (const [d, z] of drops) {
    if (gentle) continue; if (soft || sings && !(S && S.group === 'Dance')) { if (d) put(s, 'drumfill', d - 1, 'song'); put(s, 'crash', d, 'song'); continue; }
    if (d >= 4) put(s, 'longrise', d - 4, 'song'); else if (d >= 2) put(s, 'rise', d - 2, 'song'); if (d >= 2 && !film) put(s, 'roll', d - 2, 'song'); if (d) put(s, 'suck', d - 1, 'song'); put(s, 'boom', d, 'song'); if (z - d > U) put(s, 'crash', d + U, 'song');
  }
  if (!gentle) for (const [x] of solos) put(s, quiet ? 'crash' : 'whoosh', x, 'song'); if (!gentle) put(s, quiet || sings ? 'crash' : 'boom', T, 'song'); { const fx = s.tracks.find(t => t.kind === 'bits'); if (fx && !fx.set) fx.vol = sings || quiet ? 0.6 : 0.8; } if (S) { sweep(s, 'style'); loops(s, S, s.style.v); }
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
export async function makeSong(join) { await idle(); change(s => { if (s.sections) flat(s); lay(s); }, join ? { join } : {}); await idle(); quietOnes(); if (arranged()) balance(true, 'song'); }
/* no rests, no answers */
const quietOnes = () => { const none = song.now.tracks.filter(t => t.role === 'answer' && (stems.get(t.id) || {}).empty).map(t => t.id); if (none.length) change(s => { s.tracks = s.tracks.filter(t => !none.includes(t.id)); }, { join: true }); };
/* ---------- one tap ---------- */
/* what each style wants: how lively the singing is (0 to 1), whether it leans minor (-1) or major (1), and whether it can count in three */
const WANTS = { lofi: [0.3, -0.3], jazz: [0.38, 0], calm: [0.12, 0, 1], filmsong: [0.48, 0, 1], mappila: [0.62, 0.2, 1], melam: [0.95, 0, 1], desi: [0.8, 0.1], devotional: [0.24, 0.1, 1], house: [0.75, 0], festival: [0.92, 0.3], future: [0.66, 0.4], trap: [0.7, -0.6], dubstep: [0.95, -0.6], dnb: [0.97, -0.2], phonk: [0.85, -0.8], eighties: [0.62, -0.1], reggaeton: [0.72, -0.2], band: [0.55, 0.4, 1], film: [0.42, -0.4, 1] };
/* every style, the best match for this singing first */
export function suits() {
  const s = song.now, top = s.tracks.find(t => isTune(t) && !t.follow), n = top ? notesOf(top) : [], secs = n.length ? (n[n.length - 1].t + n[n.length - 1].d - n[0].t) * spb() : 1, busy = n.length / Math.max(1, secs), life = clamp(0.12 + 0.24 * busy + 0.1 * Math.log2(s.bpm / 90), 0.05, 1), mood = ['minor', 'harmonic', 'hindolam', 'kharaharapriya'].includes(s.scale) ? -1 : 1, three = s.beats === 3, words = top && top.inst === 'voice', home = /-IN$/i.test(navigator.language || '') || ['ml', 'hi', 'ta'].includes(document.documentElement.lang);
  const far = S => { const [lo, hi] = S.bpm; return Math.min(...[0.5, 1, 2].map(k => { const v = s.bpm * k; return v < lo ? Math.log2(lo / v) : v > hi ? Math.log2(v / hi) : 0; })); };
  return Catalog.STYLES.map(S => { const [e, m, t3] = WANTS[S.id] || [0.5, 0]; return { S, v: -3.2 * far(S) - 1.7 * Math.abs(life - e) + 0.35 * m * mood + (three ? (t3 ? 0.25 : -0.9) : 0) + (words && e > 0.83 ? -0.5 : 0) + (home && S.group === 'Indian' ? 0.22 : 0) }; }).sort((a, b) => b.v - a.v).map(x => x.S);
}
/* the best match, then others in turn, never two of a kind in a row */
export function pickStyles() { const L = suits(), out = []; while (L.length) { const i = Math.max(0, L.findIndex(S => !out.length || S.group !== out[out.length - 1].group)); out.push(...L.splice(i, 1)); } return out; }
/* Singing in, finished song out. `tell` hears about each step as it is done. The whole thing is one step to undo */
/* bar one falls one beat later in the tune. For when the app heard the strong beat in the wrong place */
const shiftBar = (s, t) => { const b = s.beats, k = t.home !== undefined ? 'home' : 'start', lead = leadOf(t); t.down += 1; t[k] -= 1; if (t[k] + lead <= 0.3 - b) { t.down -= b; t[k] += b; } };
export async function wholeSong({ style, version = 0, lead, shift, tell = () => {} } = {}) {
  await idle(); const top = song.now.tracks.find(t => isTune(t) && !t.follow); if (!top) return null; const S = Catalog.STYLES.find(x => x.id === style) || pickStyles()[0];
  change(s => { const t = s.tracks.find(q => q.id === top.id); if (lead) t.inst = lead; if (t.inst === 'voice') { t.correct = Math.max(t.correct, 0.62); t.polish = Math.max(t.polish ?? 0.6, 0.7); } if (shift && t.map) shiftBar(s, t); dress(s, S.id, version, true); s.made = 1; }); tell('band'); await idle(); if (!arranged()) return null; quietOnes(); tell('song'); balance(true); tell('mix'); return S;
}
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
