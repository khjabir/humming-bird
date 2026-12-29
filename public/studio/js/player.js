/* The mixer and transport. Volume, pan, tone and room are live audio nodes, so they never need a new render. */
/* global Engine */
import { song, len, spb, stems, onStem, every } from './song.js';
let ac, live; const rooms = new Map(); const listeners = new Set();
export const transport = { playing: false, loop: true, pos: 0, on: f => listeners.add(f) };
const tell = () => listeners.forEach(f => f());
export function context() { if (!ac) { ac = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); } return ac; }
export async function wake(mode) { const c = context(); try { if (navigator.audioSession) navigator.audioSession.type = mode || 'playback'; } catch { /* older Safari */ } if (c.state !== 'running') await Promise.race([c.resume(), new Promise(ok => setTimeout(ok, 900))]).catch(() => {}); return c; }
const impulse = c => { const r = c.sampleRate; if (!rooms.has(r)) rooms.set(r, Engine.roomIR(r)); const ir = rooms.get(r), b = c.createBuffer(2, ir[0].length, r); ir.forEach((x, i) => b.copyToChannel(x, i)); return b; };

/* one graph for listening and for exporting, so the file sounds like the app */
export function graph(c, out) {
  const master = c.createGain(), lim = c.createDynamicsCompressor(), room = c.createConvolver(), wet = c.createGain(); room.normalize = false; room.buffer = impulse(c); wet.gain.value = 0.9; lim.threshold.value = -9; lim.knee.value = 8; lim.ratio.value = 8; lim.attack.value = 0.004; lim.release.value = 0.2;
  room.connect(wet).connect(master); master.connect(lim).connect(out || c.destination); return { c, master, lim, room, strips: new Map() };
}
export function strip(g, t) {
  let s = g.strips.get(t.id); if (s) return s; const c = g.c; s = { gate: c.createGain(), low: c.createBiquadFilter(), high: c.createBiquadFilter(), vol: c.createGain(), pan: c.createStereoPanner ? c.createStereoPanner() : c.createGain(), send: c.createGain() };
  s.low.type = 'lowshelf'; s.low.frequency.value = 260; s.high.type = 'highshelf'; s.high.frequency.value = 3200; s.gate.connect(s.low).connect(s.high).connect(s.vol).connect(s.pan).connect(g.master); s.vol.connect(s.send).connect(g.room); g.strips.set(t.id, s); return s;
}
export const audible = t => !t.mute && (!song.now.tracks.some(q => q.solo) || t.solo);
export function setStrip(g, t, soon = true) {
  const s = strip(g, t), at = g.c.currentTime, set = (p, v) => soon ? p.setTargetAtTime(v, at, 0.015) : p.setValueAtTime(v, 0), tone = t.tone || 0;
  set(s.gate.gain, audible(t) ? 1 : 0); set(s.vol.gain, t.vol * t.vol * 1.4); if (s.pan.pan) set(s.pan.pan, t.pan || 0); set(s.send.gain, (t.room || 0) * 0.8); set(s.high.gain, tone * 9); set(s.low.gain, -tone * 5);
}
export function mix() { if (live) { live.master.gain.setTargetAtTime(song.now.master ?? 0.9, live.c.currentTime, 0.015); for (const t of song.now.tracks) setStrip(live, t); for (const id of [...live.strips.keys()]) if (!song.now.tracks.some(t => t.id === id)) { live.strips.get(id).vol.disconnect(); live.strips.get(id).pan.disconnect(); live.strips.delete(id); } } }
export const levelMeter = () => { if (!live) return 0; if (!live.meter) { live.meter = live.c.createAnalyser(); live.meter.fftSize = 512; live.lim.connect(live.meter); live.buf = new Float32Array(512); } live.meter.getFloatTimeDomainData(live.buf); let e = 0; for (const v of live.buf) e += v * v; return Math.min(1, Math.sqrt(e / 512) * 5); };

/* place one track's stem on the clock. `at` is the context time of song second 0. */
export function place(g, t, at, from, end, fade = 0.004) {
  const st = stems.get(t.id); if (!st || !st.buffer) return []; const out = [], c = g.c, S = strip(g, t);
  const put = (when, offset, dur, loop) => { const s = c.createBufferSource(), e = c.createGain(); s.buffer = st.buffer; if (loop) { s.loop = true; s.loopEnd = st.loop; } s.connect(e).connect(S.gate); const w = Math.max(when, c.currentTime || 0); e.gain.setValueAtTime(0, w); e.gain.linearRampToValueAtTime(1, w + fade); s.start(w, Math.max(0, offset + (w - when)) % (loop ? st.loop : 1e9), loop ? undefined : dur); if (loop) { s.stop(when + dur + 0.02); e.gain.setValueAtTime(1, Math.max(w + fade, when + dur)); e.gain.linearRampToValueAtTime(0, when + dur + 0.02); } s.onended = () => { e.disconnect(); }; out.push({ s, e }); };
  if (st.loop) { const a = t.start * spb(), z = end; if (z > a && z > from) { const b = Math.max(a, from); put(at + b, (b - a) % st.loop, z - b, true); } }
  else { const B = st.buffer.duration; for (let r = 0; r < (t.repeat || 1); r++) { const a = (t.start + r * every(t)) * spb() + (t.nudge || 0) / 1000; if (a + B <= from) continue; const b = Math.max(a, from); put(at + b, b - a, B - (b - a)); } }
  return out;
}
let end = 0, passes = [], timer = 0;
const kill = (x, t = 0.02) => { const n = ac.currentTime; try { x.e.gain.cancelScheduledValues(n); x.e.gain.setTargetAtTime(0, n, t / 3); x.s.stop(n + t + 0.01); } catch { /* already done */ } };
function pass(at, start) { const p = { at, start, end, nodes: new Map() }; for (const t of song.now.tracks) if (!t.recording) p.nodes.set(t.id, place(live, t, at, start, end)); passes.push(p); }
export async function play(at, o) { try { await begin(at, o); } catch (e) { console.error(e); stop(); if (transport.failed) transport.failed(e); } }
async function begin(at = transport.pos, o = {}) {
  await wake(o.mode); if (!live) live = graph(ac); stop(true); mix(); end = o.end || len(); if (!end) return; if (at >= end - 0.05) at = 0; transport.playing = true; transport.once = o.once; pass((o.when || ac.currentTime + 0.06) - at, at); clearInterval(timer);
  timer = setInterval(() => { const n = ac.currentTime, p = passes[passes.length - 1]; if (transport.loop && !transport.once) { if (p.at + p.end - n < 0.35) { end = len() || end; pass(p.at + p.end, 0); } } else if (!o.hold && n > p.at + p.end + 0.6) { stop(); transport.pos = 0; tell(); } passes = passes.filter((q, i) => i === passes.length - 1 || q.at + q.end + 4 > n); }, 60); tell();
}
export function stop(quiet) { if (transport.playing) transport.pos = now(); clearInterval(timer); passes.forEach(p => p.nodes.forEach(l => l.forEach(x => kill(x)))); passes = []; transport.playing = false; if (!quiet) tell(); }
/* where the ear is, not where the clock is */
export function now() { if (!transport.playing) return transport.pos; const t = ac.currentTime - Math.min(0.25, ac.outputLatency || ac.baseLatency || 0); let p = passes[0]; for (const q of passes) if (q.at + q.start <= t) p = q; return Math.max(0, p ? Math.min(t - p.at, p.end + 1) : transport.pos); }
export function seek(t) { t = Math.max(0, t); if (transport.playing) play(t); else { transport.pos = t; tell(); } }
/* a new render slides in under the old one while the song keeps playing */
onStem(id => { mix(); if (!transport.playing) return; const t = song.now.tracks.find(q => q.id === id); for (const p of passes) { const old = p.nodes.get(id); if (old) old.forEach(x => kill(x, 0.05)); if (t) p.nodes.set(id, place(live, t, p.at, Math.max(p.start, ac.currentTime - p.at), p.end, 0.05)); } });
export function click(when, strong) { const c = context(), o = c.createOscillator(), g = c.createGain(); o.frequency.value = strong ? 1760 : 1175; g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(strong ? 0.3 : 0.18, when + 0.002); g.gain.exponentialRampToValueAtTime(0.001, when + 0.06); o.connect(g).connect(c.destination); o.start(when); o.stop(when + 0.08); return o; }
export async function bounce(onStage) {                    // the finished song as audio
  const secs = len(), tail = 2.2, c = new OfflineAudioContext(2, Math.ceil((secs + tail) * 44100), 44100), g = graph(c); g.master.gain.value = song.now.master ?? 0.9; for (const t of song.now.tracks) { setStrip(g, t, false); if (audible(t)) place(g, t, 0, 0, secs); } if (onStage) onStage('mixing'); const b = await c.startRendering(), ch = [b.getChannelData(0), b.getChannelData(1)];
  let pk = 1e-6; for (const x of ch) for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > pk) pk = a; } const k = 0.89 / pk, f = Math.round(1.2 * 44100); for (const x of ch) { for (let i = 0; i < x.length; i++) x[i] *= k; for (let i = 0; i < f; i++) x[x.length - 1 - i] *= i / f; } return { channels: ch, sr: 44100, secs: b.duration };
}
