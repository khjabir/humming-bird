/* The mixer and transport. Volume, pan, tone and room are live audio nodes, so they never need a new render. */
/* global Engine, Catalog */
import { song, len, spb, stems, onStem, isTune, spotsOf, spanOf, leadOf, clipOn, stemAt } from './song.js';
import { run } from './engine.js';
let ac, live; const rooms = new Map(); const listeners = new Set();
export const transport = { playing: false, loop: true, pos: 0, on: f => listeners.add(f) };
const tell = () => listeners.forEach(f => f());
export function context() { if (!ac) { ac = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); } return ac; }
export async function wake(mode) { const c = context(); try { if (navigator.audioSession) navigator.audioSession.type = mode || 'playback'; } catch { /* older Safari */ } if (c.state !== 'running') await Promise.race([c.resume(), new Promise(ok => setTimeout(ok, 900))]).catch(() => {}); return c; }
const impulse = (c, secs) => { const r = c.sampleRate, id = r + '/' + secs; if (!rooms.has(id)) rooms.set(id, Engine.roomIR(r, secs)); const ir = rooms.get(id), b = c.createBuffer(2, ir[0].length, r); ir.forEach((x, i) => b.copyToChannel(x, i)); return b; };

/* One graph for listening and for saving, so the file sounds like the app.
   parts -> master -> polish (tone, glue, warmth, tape, width) -> a safety limiter. Room and echo are shared by every part. */
export function graph(c, out) {
  const n = k => c['create' + k](), gain = (v = 1) => { const g = n('Gain'); g.gain.value = v; return g; }, filt = (type, f, q) => { const b = n('BiquadFilter'); b.type = type; b.frequency.value = f; if (q) b.Q.value = q; return b; };
  const master = gain(), lim = n('DynamicsCompressor'), room = n('Convolver'), wet = gain(0.9); master.channelCount = 2; master.channelCountMode = 'explicit'; room.normalize = false; room.connect(wet).connect(master);
  // echo: left, then right, each repeat softer and darker
  const echo = filt('highpass', 320), dl = c.createDelay(2), dr = c.createDelay(2), pl = c.createStereoPanner ? c.createStereoPanner() : gain(), pr = c.createStereoPanner ? c.createStereoPanner() : gain(), f1 = gain(0.42), f2 = gain(0.42), dark = filt('lowpass', 3800); if (pl.pan) { pl.pan.value = -0.7; pr.pan.value = 0.7; }
  echo.connect(dl); dl.connect(pl).connect(master); dl.connect(f1).connect(dark).connect(dr); dr.connect(pr).connect(master); dr.connect(f2).connect(dl);
  // polish
  const P = { dry: gain(), floor: filt('highpass', 22, 0.6), low: filt('lowshelf', 105), mid: filt('peaking', 380, 0.8), high: filt('highshelf', 7200), glue: n('DynamicsCompressor'), push: n('WaveShaper'), tape: c.createDelay(0.05), top: filt('lowpass', c.sampleRate / 2), wow: gain(0), flut: gain(0), wet: gain(0) };
  P.push.oversample = '4x'; P.tape.delayTime.value = 0.012; const o1 = n('Oscillator'), o2 = n('Oscillator'); o1.frequency.value = 0.55; o2.frequency.value = 5.7; o1.connect(P.wow).connect(P.tape.delayTime); o2.connect(P.flut).connect(P.tape.delayTime); o1.start(); o2.start();
  const sp = c.createChannelSplitter(2), mg = c.createChannelMerger(2); P.side = [gain(), gain(0), gain(0), gain()]; sp.connect(P.side[0], 0).connect(mg, 0, 0); sp.connect(P.side[1], 1).connect(mg, 0, 0); sp.connect(P.side[2], 0).connect(mg, 0, 1); sp.connect(P.side[3], 1).connect(mg, 0, 1);
  master.connect(P.dry).connect(lim); master.connect(P.floor).connect(P.low).connect(P.mid).connect(P.high).connect(P.glue).connect(P.push).connect(P.tape).connect(P.top).connect(sp); mg.connect(P.wet).connect(lim); lim.connect(out || c.destination);
  return { c, master, lim, room, echo, delays: [dl, dr], P, strips: new Map() };
}
const curves = new Map(); const curve = push => { const id = push.toFixed(2); if (!curves.has(id)) { const y = new Float32Array(4097), k = 0.6 + push * 2.6; for (let i = 0; i < y.length; i++) { const x = (i - 2048) / 2048 * 1.5; y[i] = (Math.tanh(k * x) / k + 0.07 * push * (Math.tanh(k * x) ** 2) / k); } curves.set(id, y); } return curves.get(id); };
export const polish = () => { const f = song.now.finish || { id: 'none' }; return Catalog.FINISHES.find(x => x.id === f.id) || Catalog.FINISHES[0]; };
/* room size, echo time and the polish chosen for this song. `bypass` lets people hear the song without it */
export function setMaster(g, soon = true, bypass = false) {
  const s = song.now, F = polish(), a = s.finish ? s.finish.amount ?? 0.8 : 0, on = F.id !== 'none' && !bypass, at = g.c.currentTime, set = (p, v) => soon ? p.setTargetAtTime(v, at, 0.02) : p.setValueAtTime(v, 0), P = g.P, secs = s.space === 'hall' ? 3.4 : 1.5;
  if (g.secs !== secs) { g.secs = secs; g.room.buffer = impulse(g.c, secs); } const e = Math.min(1.2, 0.75 * spb()); if (g.beat !== e) { g.beat = e; g.delays.forEach(d => { if (soon) d.delayTime.setTargetAtTime(e, at, 0.05); else d.delayTime.value = e; }); }
  set(P.dry.gain, on ? 0 : 1); set(P.wet.gain, on ? Engine.db2a(-(F.match || 0) * a) : 0);
  if (F.id !== 'none') { const k = a; set(P.low.gain, F.low * k); set(P.mid.gain, F.mid * k); set(P.high.gain, F.high * k); set(P.floor.frequency, 22 + ((F.floor || 22) - 22) * k); set(P.top.frequency, F.top ? Math.min(g.c.sampleRate / 2 - 1, 19000 * Math.pow(F.top / 19000, k)) : g.c.sampleRate / 2); set(P.glue.threshold, -6 - 16 * F.glue * k); set(P.glue.ratio, 1.2 + 2.2 * F.glue * k); set(P.wow.gain, 0.0011 * (F.wow || 0) * k); set(P.flut.gain, 0.00007 * (F.wow || 0) * k); const w = 1 + (F.wide - 1) * k; [1 + w, 1 - w, 1 - w, 1 + w].forEach((v, i) => set(P.side[i].gain, v / 2)); const cv = curve(F.push * k); if (P.push.curve !== cv && g.cv !== cv) { g.cv = cv; P.push.curve = cv; } P.glue.attack.value = 0.025; P.glue.release.value = 0.22; P.glue.knee.value = 12; }
  const L = g.lim, hard = F.id === 'none'; L.threshold.value = hard ? -9 : -4; L.knee.value = hard ? 8 : 4; L.ratio.value = hard ? 8 : 16; L.attack.value = hard ? 0.004 : 0.002; L.release.value = hard ? 0.2 : 0.12;
}
export function strip(g, t) {
  let s = g.strips.get(t.id); if (s) return s; const c = g.c, b = (type, f, q) => { const x = c.createBiquadFilter(); x.type = type; x.frequency.value = f; if (q) x.Q.value = q; return x; }; s = { gate: c.createGain(), low: b('lowshelf', 260), high: b('highshelf', 3200), tuck: b('peaking', 1700, 0.6), lp: b('lowpass', c.sampleRate / 2), ride: c.createGain(), vol: c.createGain(), pan: c.createStereoPanner ? c.createStereoPanner() : c.createGain(), send: c.createGain(), echo: c.createGain() };
  s.echo.gain.value = 0; s.gate.connect(s.low).connect(s.high).connect(s.tuck).connect(s.lp).connect(s.ride).connect(s.vol).connect(s.pan).connect(g.master); s.vol.connect(s.send).connect(g.room); s.vol.connect(s.echo).connect(g.echo); g.strips.set(t.id, s); return s;
}
/* filters that open into a drop, and quieter stretches, in an arranged song */
export function ride(g, t, at, from) {
  const S = strip(g, t), c = g.c, bar = song.now.beats * spb(), top = c.sampleRate / 2, w = Math.max(c.currentTime || 0, at + from), f = S.lp.frequency, v = S.ride.gain; if (!t.sweep && !t.dip && !S.rode) return; S.rode = true; f.cancelScheduledValues(w); v.cancelScheduledValues(w); f.setValueAtTime(top, w); v.setValueAtTime(1, w);
  const L = t.sweep || []; for (const [x, y, a, z] of L) { const X = x * bar, Y = y * bar; if (Y <= from + 0.01) continue; const u = Math.max(0, (from - X) / (Y - X)); f.setValueAtTime(a * Math.pow(z / a, u), Math.max(w, at + X)); f.exponentialRampToValueAtTime(z, at + Y); if (!L.some(q => Math.abs(q[0] - y) < 0.01)) f.setValueAtTime(top, at + Y + 0.002); }          // left fully open, unless the next one starts right here
  for (const [x, y, a] of t.dip || []) { const X = x * bar, Y = y * bar; if (Y <= from + 0.01) continue; const s = Math.max(w, at + X); v.setValueAtTime(a, s); v.setValueAtTime(a, at + Y - 0.02); v.linearRampToValueAtTime(1, at + Y); }
}
const still = () => { if (live) for (const S of live.strips.values()) if (S.rode) { const n = ac.currentTime; S.lp.frequency.cancelScheduledValues(n); S.lp.frequency.setValueAtTime(ac.sampleRate / 2, n + 0.03); S.ride.gain.cancelScheduledValues(n); S.ride.gain.setValueAtTime(1, n + 0.03); } };
export const audible = t => !t.mute && (!song.now.tracks.some(q => q.solo) || t.solo);
export function setStrip(g, t, soon = true) {
  const s = strip(g, t), at = g.c.currentTime, set = (p, v) => soon ? p.setTargetAtTime(v, at, 0.015) : p.setValueAtTime(v, 0), tone = t.tone || 0;
  set(s.gate.gain, audible(t) ? 1 : 0); set(s.vol.gain, t.vol * t.vol * 1.4); if (s.pan.pan) set(s.pan.pan, t.pan || 0); set(s.send.gain, (t.room || 0) * 0.8); set(s.high.gain, tone * 9); set(s.low.gain, -tone * 5); set(s.echo.gain, t.echo || 0); set(s.tuck.gain, -(t.tuck || 0));
}
let bare = false; export const compare = v => { bare = v; if (live && song.now) setMaster(live, true, bare); };
export function mix() { if (live) { setMaster(live, true, bare); live.master.gain.setTargetAtTime(song.now.master ?? 0.9, live.c.currentTime, 0.015); for (const t of song.now.tracks) setStrip(live, t); for (const id of [...live.strips.keys()]) if (!song.now.tracks.some(t => t.id === id)) { live.strips.get(id).vol.disconnect(); live.strips.get(id).pan.disconnect(); live.strips.delete(id); } } }
export const levelMeter = () => { if (!live) return 0; if (!live.meter) { live.meter = live.c.createAnalyser(); live.meter.fftSize = 512; live.lim.connect(live.meter); live.buf = new Float32Array(512); } live.meter.getFloatTimeDomainData(live.buf); let e = 0; for (const v of live.buf) e += v * v; return Math.min(1, Math.sqrt(e / 512) * 5); };

/* place one track on the clock. `at` is the context time of song second 0. `st` is its sound, normally the one made for listening */
export function place(g, t, at, from, end, fade = 0.004, st = stems.get(t.id)) {
  if (!st || !(st.buffer || st.clips)) return []; const out = [], c = g.c, S = strip(g, t), q = spb(), bar = song.now.beats * q;
  const put = (buf, when, offset, dur, loop, cut) => { const s = c.createBufferSource(), e = c.createGain(); s.buffer = buf; if (loop) { s.loop = true; s.loopEnd = loop; } s.connect(e).connect(S.gate); const w = Math.max(when, c.currentTime || 0), z = when + dur, off = cut ? 0.05 : 0.02; e.gain.setValueAtTime(0, w); e.gain.linearRampToValueAtTime(1, w + fade); s.start(w, Math.max(0, offset + (w - when)) % (loop || 1e9)); if (loop || cut) { s.stop(Math.max(w, z) + off); e.gain.setValueAtTime(1, Math.max(w + fade, z)); e.gain.linearRampToValueAtTime(0, Math.max(w + fade, z) + off); } s.onended = () => { e.disconnect(); }; out.push({ s, e }); };
  // the stretches this track plays in; without any it plays from start to end
  const on = t.on ? t.on.map(([a, z]) => [a * bar, z * bar]) : [[-1e9, 1e9]], lay = (a, L, buf, loop) => { for (const [x, y] of on) { const b = Math.max(a, x, from), z = Math.min(a + L, y); if (z - b > 0.004) put(buf, at + b, b - a, z - b, loop, z < a + L - 0.004); } };
  if (st.clips) { for (const k of t.clips) { const b = clipOn(st, k), a = k.at * q; if (b && a + b.duration > from) put(b, at + Math.max(a, from), Math.max(0, from - a), b.duration); } }
  else if (st.loop) { const a = t.start * q; if (end > a) lay(a, end - a, st.buffer, st.loop); }
  else if (st.every) { for (let a = t.start * q; a < end - 0.01; a += st.every) lay(a, a + st.every > end + 0.01 ? end - a : st.buffer.duration, st.buffer); }
  else if (isTune(t)) spotsOf(t).forEach((spot, i, all) => { const a = spot * q + (t.nudge || 0) / 1000, room = all[i + 1] === undefined ? 1e9 : all[i + 1] - spot + leadOf(t), over = spanOf(t) > room + 0.05, L = over ? room * q : st.buffer.duration; if (a + L > from) { const b = Math.max(a, from); put(st.buffer, at + b, b - a, over ? a + L - b : L, 0, over); } });      // a long last note makes way for the next time round
  else lay(t.start * q, st.buffer.duration, st.buffer);
  return out;
}
let end = 0, passes = [], timer = 0;
const kill = (x, t = 0.02) => { const n = ac.currentTime; try { x.e.gain.cancelScheduledValues(n); x.e.gain.setTargetAtTime(0, n, t / 3); x.s.stop(n + t + 0.01); } catch { /* already done */ } };
function pass(at, start) { const p = { at, start, end, nodes: new Map() }; for (const t of song.now.tracks) if (!t.recording) { ride(live, t, at, start); p.nodes.set(t.id, place(live, t, at, start, end)); } passes.push(p); }
export async function play(at, o) { try { await begin(at, o); } catch (e) { console.error(e); stop(); if (transport.failed) transport.failed(e); } }
async function begin(at = transport.pos, o = {}) {
  await wake(o.mode); if (!live) live = graph(ac); stop(true); mix(); end = o.end || len(); if (!end) return; if (at >= end - 0.05) at = 0; transport.playing = true; transport.once = o.once; pass((o.when || ac.currentTime + 0.06) - at, at); clearInterval(timer);
  timer = setInterval(() => { const n = ac.currentTime, p = passes[passes.length - 1]; if (transport.loop && !transport.once) { if (p.at + p.end - n < 0.35) { end = len() || end; pass(p.at + p.end, 0); } } else if (!o.hold && n > p.at + p.end + 0.6) { stop(); transport.pos = 0; tell(); } passes = passes.filter((q, i) => i === passes.length - 1 || q.at + q.end + 4 > n); }, 60); tell();
}
export function stop(quiet) { if (transport.playing) transport.pos = now(); clearInterval(timer); passes.forEach(p => p.nodes.forEach(l => l.forEach(x => kill(x)))); passes = []; still(); transport.playing = false; if (!quiet) tell(); }
/* where the ear is, not where the clock is */
export function now() { if (!transport.playing) return transport.pos; const t = ac.currentTime - Math.min(0.25, ac.outputLatency || ac.baseLatency || 0); let p = passes[0]; for (const q of passes) if (q.at + q.start <= t) p = q; return Math.max(0, p ? Math.min(t - p.at, p.end + 1) : transport.pos); }
export function seek(t) { t = Math.max(0, t); if (transport.playing) play(t); else { transport.pos = t; tell(); } }
/* a new render slides in under the old one while the song keeps playing */
onStem(id => { mix(); relay(id); });
/* the same after a part has been moved, repeated or arranged */
export function relay(id) { if (!transport.playing) return; const t = song.now.tracks.find(q => q.id === id); if (t && passes.length) { const p = passes[passes.length - 1]; if (passes.length === 1) ride(live, t, p.at, Math.max(p.start, ac.currentTime - p.at)); } for (const p of passes) { const old = p.nodes.get(id); if (old) old.forEach(x => kill(x, 0.05)); if (t) p.nodes.set(id, place(live, t, p.at, Math.max(p.start, ac.currentTime - p.at), p.end, 0.05)); } }
/* hear one drop or effect by itself */
let solo; export async function audition(b, vol = 0.8) { await wake(); if (!live) live = graph(ac); if (solo) try { solo.stop(); } catch { /* finished */ } const s = ac.createBufferSource(), g = ac.createGain(); g.gain.value = vol; s.buffer = b; s.connect(g).connect(live.master); if (!transport.playing) live.master.gain.value = song.now.master ?? 0.9; s.start(); solo = s; return s; }
export const hush = () => { if (solo) try { solo.stop(); } catch { /* finished */ } solo = null; };
export function click(when, strong) { const c = context(), o = c.createOscillator(), g = c.createGain(); o.frequency.value = strong ? 1760 : 1175; g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(strong ? 0.3 : 0.18, when + 0.002); g.gain.exponentialRampToValueAtTime(0.001, when + 0.06); o.connect(g).connect(c.destination); o.start(when); o.stop(when + 0.08); return o; }
/* The finished song as audio at any quality. Every part is made again at the chosen rate, then mixed in one go,
   or in a few helpings when they would not fit in memory together. The last step sets the loudness and catches the peaks. */
const tail = (ch, rate) => { const n = ch[0].length, f = Math.round(1.2 * rate); for (const x of ch) for (let j = 0; j < f; j++) x[n - 1 - j] *= j / f; return ch; };
export async function bounce(rate = 44100, onStage = () => {}, only) {
  const secs = len(), n = Math.ceil((secs + (song.now.space === 'hall' ? 4 : 2.2)) * rate), parts = only ? [only] : song.now.tracks.filter(audible), LIMIT = 260e6, size = b => b.length * b.numberOfChannels * 4, F = polish(); let sum = null, tray = [], held = 0, i = 0;
  const mixed = async (last, extra) => {
    const c = new OfflineAudioContext(2, n, rate), g = graph(c), raw = !last || only; setMaster(g, false, raw); if (raw) { g.master.disconnect(); g.master.connect(c.destination); g.master.gain.value = only ? 0.7 : 1; } else { g.master.gain.value = song.now.master ?? 0.9; if (F.id !== 'none') { g.lim.disconnect(); g.P.dry.disconnect(); g.P.wet.disconnect(); g.P.wet.connect(c.destination); } }
    if (extra) { const s = c.createBufferSource(); s.buffer = extra; s.connect(g.master); s.start(); } for (const [t, st] of tray) { setStrip(g, t, false); if (only) g.strips.get(t.id).gate.gain.setValueAtTime(1, 0); ride(g, t, 0, 0); place(g, t, 0, 0, secs, 0.004, st); } tray = []; held = 0; return c.startRendering();
  };
  for (const t of parts) {
    onStage(i++ / (parts.length + 1) * 0.6); const st = await stemAt(t, rate); if (!st) continue; tray.push([t, st]); held += st.clips ? [...st.clips.values()].reduce((a, b) => a + size(b), 0) : size(st.buffer);
    if (held > LIMIT && !only) { const b = await mixed(false); if (!sum) sum = b; else for (let k = 0; k < 2; k++) { const x = b.getChannelData(k), y = sum.getChannelData(k); for (let j = 0; j < n; j++) y[j] += x[j]; } }
  }
  onStage(0.65); const b = await mixed(true, sum), ch = tail([b.getChannelData(0), b.getChannelData(1)], rate); onStage(0.88); if (only) return { channels: ch, sr: rate, secs: n / rate };
  if (F.id !== 'none') { const r = await run('finish', { channels: ch, sr: rate, loud: F.loud }); return { channels: r.channels, sr: rate, secs: n / rate }; }
  let pk = 1e-6; for (const x of ch) for (let j = 0; j < n; j++) { const a = Math.abs(x[j]); if (a > pk) pk = a; } const k = 0.89 / pk; for (const x of ch) for (let j = 0; j < n; j++) x[j] *= k; return { channels: ch, sr: rate, secs: n / rate };
}
