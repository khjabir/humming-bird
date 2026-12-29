/* Runs the sound engine away from the page, so the screen never stutters.
   Holds a few instruments at a time and only decodes the recordings a melody really uses. */
/* global Engine */
importScripts('engine.js');
const E = Engine, insts = new Map(), tracks = new Map(), waiting = new Map(), LIMIT = 40e6;
let askId = 0, queue = Promise.resolve();
const ask = (what, body, transfer = []) => new Promise((ok, no) => { const id = ++askId; waiting.set(id, { ok, no }); postMessage({ ask: id, what, ...body }, transfer); });

const sizeOf = m => (m.size || 0) + [...(m.samples || []), ...(m.lanes || []).flatMap(l => l.hits)].reduce((s, x) => s + (x.data ? x.data.byteLength : 0), 0);
function trim(keep) { let sum = 0; for (const m of insts.values()) sum += sizeOf(m); for (const [id, m] of insts) { if (sum <= LIMIT) break; if (id === keep) continue; sum -= sizeOf(m); insts.delete(id); } }
async function get(id) {
  if (insts.has(id)) { const m = insts.get(id); insts.delete(id); insts.set(id, m); return m; }     // most recent last
  let m; if (id.startsWith('mine-')) { m = await ask('instrument', { id }); if (!m) throw new Error('gone'); }
  else { let b; try { const r = await fetch('../sounds/' + id + '.hum'); if (!r.ok) throw 0; b = await r.arrayBuffer(); } catch { b = await ask('file', { id }); }     // some phone web views only let the page itself read files
    m = E.open(b); m.size = b.byteLength; }
  insts.set(id, m); return m;
}
async function decode(list, fill) { await Promise.all(list.filter(s => !s.data).map(async s => { const b = s.bytes.slice(); const r = await ask('decode', { bytes: b.buffer }, [b.buffer]); fill(r.data, r.sr, s); })); }

/* what the timeline needs to draw */
const viewOf = perf => perf.phrases.map(p => { const n = Math.ceil(p.len / 4), m = new Float32Array(n), r = new Float32Array(n); for (let i = 0; i < n; i++) { m[i] = p.midi[i * 4]; r[i] = p.rel[i * 4]; } return { t: p.t, len: p.len / E.FPS, midi: m, rel: r }; });
const cutTrack = (t, a, b) => { if (!a && !b) return t; const m = Float32Array.from(t.midi), d = Float32Array.from(t.db), i0 = Math.round((a || 0) * E.FPS), i1 = b ? Math.round(b * E.FPS) : t.n; for (let i = 0; i < t.n; i++) if (i < i0 || i >= i1) { m[i] = NaN; d[i] = -100; } return { ...t, midi: m, db: d }; };

const ops = {
  async analyse({ take, pcm, sr }) {
    const x = Float32Array.from(pcm, v => v / 32768), t = E.trackPitch(x, sr); tracks.set(take, t);
    const ph = E.phrases(t), key = ph.length ? E.guessKey(t) : null, notes = ph.length ? E.notesFrom(E.shape(t, { range: [0, 127], centre: 60 }, { correct: 0.75 })) : [];
    return { track: { n: t.n, midi: t.midi, db: t.db, conf: t.conf, gate: t.gate, ref: t.ref, duration: t.duration, fps: t.fps }, key, notes, tempo: E.findTempo(notes), first: ph.length ? ph[0].a / E.FPS : 0, last: ph.length ? (ph[ph.length - 1].a + ph[ph.length - 1].len) / E.FPS : 0 };
  },
  async put({ take, track }) { tracks.set(take, track); return true; },
  async drop({ take }) { tracks.delete(take); return true; },
  async tune({ take, inst, opts, from, to }) {
    if (!tracks.has(take)) { const t = await ask('track', { take }); if (!t) throw new Error('gone'); tracks.set(take, t); }
    const t = cutTrack(tracks.get(take), from, to); let r;
    if (inst === 'voice') { const p = await ask('pcm', { take }), a = Math.round((from || 0) * p.sr), b = to ? Math.round(to * p.sr) : p.pcm.length, x = new Float32Array(p.pcm.length); for (let i = Math.max(0, a); i < b && i < x.length; i++) x[i] = p.pcm[i] / 32768; r = E.renderVoice(x, p.sr, t, opts); }
    else { const m = await get(inst), perf = E.shape(t, m, opts); if (!perf.phrases.length) return { empty: true }; if (m.kind === 'pluck') await decode([...new Set(E.plan(m, perf).map(v => m.samples[v.s]))], E.sample); r = E.render(t, m, { perf }); trim(inst); }
    return { sr: r.sr, channels: r.channels, view: viewOf(r.perf), notes: E.notesFrom(r.perf) };
  },
  async parts({ inst, lanes, secs }) {                       // chords and bass
    const m = await get(inst), used = lanes.filter(l => l.length); if (!used.length) return { empty: true };
    const R = m.range, fit = l => l.map(n => { let q = n.midi; while (q < R[0]) q += 12; while (q > R[1]) q -= 12; return { ...n, midi: q }; }), L = used.map(fit);
    if (m.kind === 'pluck') { const need = new Set(); for (const l of L) E.plan(m, { phrases: l.map(n => ({ t: n.t, len: 200, notes: [{ a: 0, b: 200, m: n.midi, midi: n.midi, rel: n.vel }] })) }).forEach(v => need.add(m.samples[v.s])); await decode([...need], E.sample); }
    const r = E.renderNotes(m, L, secs); trim(inst); return { sr: r.sr, channels: r.channels };
  },
  async beat({ kit, hits, secs }) {
    const m = await get(kit), names = new Set(hits.map(h => h.lane)); await decode(m.lanes.filter(l => names.has(l.id) || names.has(l.as)).flatMap(l => l.hits), E.hit); const r = E.renderHits(m, hits, secs); trim(kit); return { sr: r.sr, channels: r.channels };
  },
  async kit({ kit }) { const m = await get(kit); return m.lanes.map(l => ({ id: l.id, name: l.name, as: l.as })); },
  async beatbox({ pcm, sr }) { return E.beatbox(Float32Array.from(pcm, v => v / 32768), sr); },
  async learn({ data, sr, as, name }) { const r = E.learn(data, sr, { id: as, name }); return r; },
  async wav({ channels, sr }) { return E.wav(channels, sr); }
};
onmessage = e => {
  const d = e.data; if (d.reply) { const w = waiting.get(d.reply); waiting.delete(d.reply); if (d.error) w.no(new Error(d.error)); else w.ok(d.value); return; }
  queue = queue.then(async () => { try { const v = await ops[d.op](d), tr = []; if (v && v.channels) for (const c of v.channels) tr.push(c.buffer); if (v instanceof ArrayBuffer) tr.push(v); postMessage({ id: d.id, value: v }, tr); } catch (x) { postMessage({ id: d.id, error: String(x && x.message || x) }); } });
};
