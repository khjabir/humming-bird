/* Runs the sound engine away from the page, so the screen never stutters.
   Holds a few instruments at a time and only decodes the recordings a melody really uses. */
/* global Engine, Club, lamejs */
importScripts('engine.js', 'club.js');
const E = Engine, insts = new Map(), tracks = new Map(), waiting = new Map(), LIMIT = 40e6;
let askId = 0, queue = Promise.resolve();
const ask = (what, body, transfer = []) => new Promise((ok, no) => { const id = ++askId; waiting.set(id, { ok, no }); postMessage({ ask: id, what, ...body }, transfer); });

const sizeOf = m => (m.size || 0) + [...(m.samples || []), ...(m.lanes || []).flatMap(l => l.hits)].reduce((s, x) => s + (x.data ? x.data.byteLength : 0), 0);
function trim(keep) { let sum = 0; for (const m of insts.values()) sum += sizeOf(m); for (const [id, m] of insts) { if (sum <= LIMIT) break; if (id === keep) continue; sum -= sizeOf(m); insts.delete(id); } }
async function get(id) {
  if (insts.has(id)) { const m = insts.get(id); insts.delete(id); insts.set(id, m); return m; }     // most recent last
  if (Club.SYNTHS.includes(id)) return Club.instrument(id); let m; if (Club.KITS.includes(id)) m = Club.kit(id); else if (id.startsWith('mine-')) { m = await ask('instrument', { id }); if (!m) throw new Error('gone'); }
  else { let b; try { const r = await fetch('../sounds/' + id + '.hum'); if (!r.ok) throw 0; b = await r.arrayBuffer(); } catch { b = await ask('file', { id }); }     // some phone web views only let the page itself read files
    m = E.open(b); m.size = b.byteLength; }
  insts.set(id, m); return m;
}
async function decode(list, fill) { await Promise.all(list.filter(s => !s.data).map(async s => { const b = s.bytes.slice(); const r = await ask('decode', { bytes: b.buffer }, [b.buffer]); fill(r.data, r.sr, s); })); }

/* finish a part: duck it to the beat if asked, then convert it to the rate it will be played at */
const out = (r, d, ring) => { const ch = d.pump ? E.pump(r.channels, r.sr, d.beat, d.pump, d.beatAt || 0) : r.channels, to = d.rate || r.sr; return { sr: to, channels: E.rate(ch, r.sr, to, ring) }; };
/* what the timeline needs to draw */
const viewOf = perf => perf.phrases.map(p => { const n = Math.ceil(p.len / 4), m = new Float32Array(n), r = new Float32Array(n); for (let i = 0; i < n; i++) { m[i] = p.midi[i * 4]; r[i] = p.rel[i * 4]; } return { t: p.t, len: p.len / E.FPS, midi: m, rel: r }; });
/* corrected notes that fall inside the trimmed take */
const within = (o, a, b) => o.notes && (a || b) ? { ...o, notes: o.notes.filter(n => n.b > (a || 0) + 0.03 && n.a < (b || 1e9) - 0.03).map(n => ({ ...n, a: Math.max(n.a, a || 0), b: Math.min(n.b, b || 1e9) })) } : o;
const cutTrack = (t, a, b) => { if (!a && !b) return t; const m = Float32Array.from(t.midi), d = Float32Array.from(t.db), i0 = Math.round((a || 0) * E.FPS), i1 = b ? Math.round(b * E.FPS) : t.n; for (let i = 0; i < t.n; i++) if (i < i0 || i >= i1) { m[i] = NaN; d[i] = -100; } return { ...t, midi: m, db: d }; };

const CRC = Int32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
const spotless = { key: '', x: null };       // the last take with its background noise removed
const trackOf = async take => { if (!tracks.has(take)) { const t = await ask('track', { take }); if (!t) throw new Error('gone'); tracks.set(take, t); } return tracks.get(take); };
const ops = {
  async notes({ take, opts, from, to }) { const t = cutTrack(await trackOf(take), from, to); return E.readNotes(t, within(opts, from, to)); },
  async analyse({ take, pcm, sr }) {
    const x = Float32Array.from(pcm, v => v / 32768), t = E.trackPitch(x, sr); tracks.set(take, t);
    const ph = E.phrases(t), key = ph.length ? E.guessKey(t) : null, notes = ph.length ? E.notesFrom(E.shape(t, { range: [0, 127], centre: 60 }, { correct: 0.75 })) : [];
    return { track: { n: t.n, midi: t.midi, db: t.db, conf: t.conf, gate: t.gate, ref: t.ref, duration: t.duration, fps: t.fps }, key, notes, tempo: E.findTempo(notes), feel: E.follow(E.attacks(t, notes)), open: E.openness(x, sr, t), first: ph.length ? ph[0].a / E.FPS : 0, last: ph.length ? (ph[ph.length - 1].a + ph[ph.length - 1].len) / E.FPS : 0 };
  },
  async put({ take, track }) { tracks.set(take, track); return true; },
  async drop({ take }) { tracks.delete(take); return true; },
  async tune(d) {
    const { take, inst, from, to } = d; let { opts } = d;
    const t = cutTrack(await trackOf(take), from, to); let r; opts = within(opts, from, to); if (opts.vary && inst !== 'voice') opts = { ...opts, notes: E.vary(t, { ...opts, beat: d.beat / (opts.stretch || 1) }) };
    if (inst === 'voice') { const p = await ask('pcm', { take }), a = Math.round((from || 0) * p.sr), b = to ? Math.round(to * p.sr) : p.pcm.length, x = new Float32Array(p.pcm.length); for (let i = Math.max(0, a); i < b && i < x.length; i++) x[i] = p.pcm[i] / 32768; if (opts.clean) { if (spotless.key !== take) { spotless.key = take; spotless.x = E.cleanVoice(Float32Array.from(p.pcm, v => v / 32768), p.sr); } for (let i = 0; i < x.length; i++) x[i] = i >= a && i < b ? spotless.x[i] : 0; } r = E.renderVoice(x, p.sr, t, opts); }
    else { const m = await get(inst), perf = E.shape(t, m, opts); m.beat = d.beat; if (!perf.phrases.length) return { empty: true }; if (m.kind === 'pluck') await decode([...new Set(E.plan(m, perf).map(v => m.samples[v.s]))], E.sample); r = E.render(t, m, { perf }); trim(inst); }
    let view = viewOf(r.perf), notes = E.notesFrom(r.perf); if (d.win) { const a = Math.max(0, d.win[0]), n = Math.round(a * r.sr), z = Math.round((d.win[1] + 2.5) * r.sr); r.channels = r.channels.map(c => c.slice(n, z)); view = view.map(p => ({ ...p, t: p.t - a })); notes = notes.map(q => ({ ...q, t: q.t - a })); }      // only a part of the take
    return { ...out(r, d), view, notes };
  },
  async parts(d) {                                           // chords and bass
    const { inst, lanes, secs } = d, m = await get(inst), used = lanes.filter(l => l.length); if (!used.length) return { empty: true };
    const R = m.range, fit = l => l.map(n => { let q = n.midi; while (q < R[0]) q += 12; while (q > R[1]) q -= 12; return { ...n, midi: q }; }), L = used.map(fit);
    if (m.kind === 'pluck') { const need = new Set(); for (const l of L) E.plan(m, { phrases: l.map(n => ({ t: n.t, len: 200, notes: [{ a: 0, b: 200, m: n.midi, midi: n.midi, rel: n.vel }] })) }).forEach(v => need.add(m.samples[v.s])); await decode([...need], E.sample); }
    m.beat = d.beat; const r = E.renderNotes(m, L, secs); trim(inst); return out(r, d);
  },
  async beat(d) {
    const { kit, hits, secs } = d, m = await get(kit), names = new Set(hits.map(h => h.lane)); await decode(Club.KITS.includes(kit) ? [] : m.lanes.filter(l => names.has(l.id) || names.has(l.as)).flatMap(l => l.hits), E.hit); const r = E.renderHits(m, hits, secs); trim(kit); return out(r, d, true);
  },
  async bit(d) { return out(Club.bit(d.bit, d), { rate: d.rate }); },          // one drop, rise or fill
  async convert({ channels, sr, rate }) { return { sr: rate, channels: E.rate(channels, sr, rate) }; },
  async kit({ kit }) { const m = await get(kit); return m.lanes.map(l => ({ id: l.id, name: l.name, as: l.as })); },
  async beatbox({ pcm, sr }) { return E.beatbox(Float32Array.from(pcm, v => v / 32768), sr); },
  async learn({ data, sr, as, name }) { const r = E.learn(data, sr, { id: as, name }); return r; },
  async finish({ channels, sr, loud }) { return { channels: E.finish(channels, sr, loud) }; },      // loudness and peaks
  async wav({ channels, sr, bits }) { return E.wav(channels, sr, bits); },
  async part(d) { const b = await (d.bits ? ops.wav(d) : ops.mp3(d)), u = new Uint8Array(b); let c = -1; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return { data: b, crc: (c ^ -1) >>> 0 }; },      // one file for a ZIP
  async mp3({ channels, sr }) {
    if (typeof lamejs === 'undefined') importScripts('../vendor/lame.min.js'); const enc = new lamejs.Mp3Encoder(2, sr, 320), n = channels[0].length, parts = [], N = 1152, q = channels.map(() => new Int16Array(N)); let size = 0;
    for (let i = 0; i < n; i += N) { const m = Math.min(N, n - i); q.forEach((y, k) => { const x = channels[k]; for (let j = 0; j < m; j++) y[j] = Math.max(-32768, Math.min(32767, Math.round(x[i + j] * 32767 + Math.random() - Math.random()))); }); const b = enc.encodeBuffer(q[0].subarray(0, m), q[1].subarray(0, m)); if (b.length) { parts.push(new Uint8Array(b)); size += b.length; } }
    const e = enc.flush(); if (e.length) { parts.push(new Uint8Array(e)); size += e.length; } const u = new Uint8Array(size); let o = 0; for (const p of parts) { u.set(p, o); o += p.length; } return u.buffer;
  }
};
onmessage = e => {
  const d = e.data; if (d.reply) { const w = waiting.get(d.reply); waiting.delete(d.reply); if (d.error) w.no(new Error(d.error)); else w.ok(d.value); return; }
  queue = queue.then(async () => { try { const v = await ops[d.op](d), tr = []; if (v && v.channels) for (const c of v.channels) tr.push(c.buffer); if (v instanceof ArrayBuffer) tr.push(v); if (v && v.data instanceof ArrayBuffer) tr.push(v.data); postMessage({ id: d.id, value: v }, tr); } catch (x) { postMessage({ id: d.id, error: String(x && x.message || x) }); } });
};
