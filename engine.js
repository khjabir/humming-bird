/* Musix sound engine: turns a hummed or sung melody into an instrument performance.
   No dependencies. Runs in the browser and in Node.

   voice  -> trackPitch()  : pitch + loudness, 200 times a second
          -> shape()       : phrases, tuning, scale correction, expression
          -> render()      : drives an instrument model along that curve
   Two kinds of instrument model:
     "sustain"  bowed / blown. Harmonics and breath noise measured from real notes, re-synthesised
                at whatever pitch the voice is at, so slides and gamakas carry over.
     "pluck"    struck / plucked. Real recordings, re-struck on every note and bent with the voice. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.Musix = factory(); root.Musix.source = factory.toString(); }   // the source is handed to a worker
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SR = 44100, FPS = 200, TAU = Math.PI * 2;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  const midiOf = f => 69 + 12 * Math.log2(f / 440);
  const db2a = d => Math.pow(10, d / 20);
  const pct = (arr, p) => { if (!arr.length) return 0; const s = Float64Array.from(arr).sort(); return s[clamp(Math.round((s.length - 1) * p), 0, s.length - 1)]; };

  /* ---------- basics ---------- */
  class FFT {
    constructor(n) {
      this.n = n; this.c = new Float64Array(n / 2); this.s = new Float64Array(n / 2); this.r = new Uint32Array(n);
      for (let i = 0; i < n / 2; i++) { this.c[i] = Math.cos(TAU * i / n); this.s[i] = Math.sin(TAU * i / n); }
      const b = Math.log2(n); for (let i = 0; i < n; i++) { let r = 0; for (let j = 0; j < b; j++) if (i >> j & 1) r |= 1 << (b - 1 - j); this.r[i] = r; }
    }
    run(re, im, inv) {
      const { n, c, s, r } = this;
      for (let i = 0; i < n; i++) { const j = r[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
      for (let size = 2; size <= n; size <<= 1) {
        const h = size >> 1, st = n / size;
        for (let i = 0; i < n; i += size) for (let j = 0, k = 0; j < h; j++, k += st) {
          const wr = c[k], wi = inv ? s[k] : -s[k], a = i + j, b = a + h;
          const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        }
      }
      if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
    }
  }
  const ffts = {}; const fft = n => ffts[n] || (ffts[n] = new FFT(n));

  function resample(x, from, to) {               // windowed-sinc
    if (from === to) return Float32Array.from(x);
    const ratio = from / to, n = Math.floor(x.length / ratio), y = new Float32Array(n), cut = Math.min(1, 1 / ratio) * 0.95, W = Math.ceil(12 / cut);
    for (let i = 0; i < n; i++) {
      const p = i * ratio, c = Math.floor(p); let s = 0, w = 0;
      for (let j = c - W + 1; j <= c + W; j++) {
        const d = p - j, a = Math.PI * d * cut, h = (Math.abs(d) < 1e-9 ? 1 : Math.sin(a) / a) * (0.5 + 0.5 * Math.cos(Math.PI * d / W));
        w += h; if (j >= 0 && j < x.length) s += x[j] * h;
      } y[i] = s / w;
    } return y;
  }
  function highpass(x, sr, f) { const y = new Float32Array(x.length), a = Math.exp(-TAU * f / sr); let p = 0, q = 0; for (let i = 0; i < x.length; i++) { q = a * (q + x[i] - p); p = x[i]; y[i] = q; } return y; }
  function smooth(a, r) { if (r < 1) return Float32Array.from(a); const n = a.length, y = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0, w = 0; for (let j = Math.max(0, i - r); j <= Math.min(n - 1, i + r); j++) { const h = 0.5 + 0.5 * Math.cos(Math.PI * (j - i) / (r + 1)); s += a[j] * h; w += h; } y[i] = s / w; } return y; }
  function median(a, r) { const n = a.length, y = new Float32Array(n), b = []; for (let i = 0; i < n; i++) { b.length = 0; for (let j = Math.max(0, i - r); j <= Math.min(n - 1, i + r); j++) b.push(a[j]); b.sort((p, q) => p - q); y[i] = b[b.length >> 1]; } return y; }

  /* ---------- pitch tracking (YIN candidates + Viterbi path) ---------- */
  function trackPitch(input, sr, o = {}) {
    const fmin = o.fmin || 65, fmax = o.fmax || 1500;
    const R = fmax > 1800 ? 44100 : 22050, x = highpass(resample(input, sr, R), R, 50);
    const maxLag = Math.ceil(R / fmin) + 2, minLag = Math.max(2, Math.floor(R / fmax) - 1);
    const W = o.window ? Math.round(o.window * R) : Math.round(R * 0.046); let N = 1; while (N < W + maxLag + 1) N <<= 1;
    const F = fft(N), n = Math.floor(x.length / R * FPS), hop = R / FPS;
    const ar = new Float64Array(N), ai = new Float64Array(N), br = new Float64Array(N), bi = new Float64Array(N);
    const db = new Float32Array(n), cands = new Array(n), d = new Float64Array(maxLag + 1);
    const at = i => i >= 0 && i < x.length ? x[i] : 0;
    for (let i = 0; i < n; i++) {
      const s = Math.round(i * hop - W / 2); let e = 0;
      ar.fill(0); ai.fill(0); br.fill(0); bi.fill(0);
      for (let j = 0; j < W; j++) { const v = at(s + j); ar[j] = v; }
      for (let j = 0; j < W + maxLag; j++) br[j] = at(s + j);
      const hw = Math.round(R * 0.012); for (let j = -hw; j <= hw; j++) { const v = at(Math.round(i * hop) + j), h = 0.5 + 0.5 * Math.cos(Math.PI * j / hw); e += v * v * h; }
      db[i] = 10 * Math.log10(e / hw + 1e-10);
      F.run(ar, ai); F.run(br, bi);
      for (let k = 0; k < N; k++) { const r = ar[k] * br[k] + ai[k] * bi[k], m = ar[k] * bi[k] - ai[k] * br[k]; br[k] = r; bi[k] = m; }
      F.run(br, bi, true);
      let e0 = 0; for (let j = 0; j < W; j++) { const v = at(s + j); e0 += v * v; }
      let et = e0, cum = 0; d[0] = 1;
      for (let t = 1; t <= maxLag; t++) { const a = at(s + t - 1), b = at(s + t + W - 1); et += b * b - a * a; const df = Math.max(0, e0 + et - 2 * br[t]); cum += df; d[t] = cum > 1e-12 ? df * t / cum : 1; }
      const c = [];
      for (let t = minLag; t < maxLag; t++) if (d[t] < 0.55 && d[t] <= d[t - 1] && d[t] < d[t + 1]) {
        const q = d[t - 1] - 2 * d[t] + d[t + 1], off = q > 1e-12 ? clamp((d[t - 1] - d[t + 1]) / (2 * q), -0.5, 0.5) : 0;
        c.push([midiOf(R / (t + off)), Math.max(0, d[t]) + 0.012 * Math.log2(t / minLag)]);
      }
      c.sort((p, q) => p[1] - q[1]); cands[i] = c.slice(0, 6);
    }
    // silence gate from the recording's own noise floor
    const lo = pct(db, 0.08), hi = pct(db, 0.97), gate = Math.max(hi - 42, Math.min(lo + 9, hi - 18));
    // Viterbi: last state = unvoiced
    const UV = 0.34; let prev = [], back = [];
    for (let i = 0; i < n; i++) {
      const c = cands[i], quiet = db[i] < gate ? 1 : 0, cur = [], bk = [], pc = i ? cands[i - 1] : [];
      for (let j = 0; j <= c.length; j++) {
        const uv = j === c.length, loc = uv ? UV : c[j][1] + quiet; let best = Infinity, bi2 = 0;
        if (!i) best = 0; else for (let k = 0; k <= pc.length; k++) {
          const pu = k === pc.length; let tr; if (uv && pu) tr = 0; else if (uv || pu) tr = 0.22; else { const jump = Math.abs(c[j][0] - pc[k][0]); tr = jump < 0.6 ? 0.02 * jump : 0.03 + 0.085 * jump; }
          const v = prev[k] + tr; if (v < best) { best = v; bi2 = k; }
        }
        cur.push(best + loc); bk.push(bi2);
      }
      prev = cur; back.push(bk);
    }
    const midi = new Float32Array(n).fill(NaN), conf = new Float32Array(n);
    if (n) { let j = prev.indexOf(Math.min(...prev)); for (let i = n - 1; i >= 0; i--) { const c = cands[i]; if (j < c.length) { midi[i] = c[j][0]; conf[i] = 1 - c[j][1]; } j = back[i][j]; } }
    return { fps: FPS, n, midi, conf, db, gate, ref: hi, duration: input.length / sr };
  }

  /* ---------- phrases, notes, key ---------- */
  function phrases(t) {
    const { n, midi, db } = t, out = []; let s = -1;
    const v = i => i < n && !Number.isNaN(midi[i]);
    for (let i = 0; i <= n; i++) { if (v(i)) { if (s < 0) s = i; } else if (s >= 0) { out.push([s, i]); s = -1; } }
    // bridge the short gaps that consonants make, unless there was real silence
    const m = []; for (const g of out) { const p = m[m.length - 1]; if (p && g[0] - p[1] <= 0.11 * FPS && Math.abs(midi[g[0]] - midi[p[1] - 1]) < 9) { p[1] = g[1]; } else m.push([...g]); }
    return m.filter(g => { let pk = -200; for (let i = g[0]; i < g[1]; i++) if (db[i] > pk) pk = db[i]; return g[1] - g[0] >= 0.075 * FPS && pk > t.ref - 30; })
      .map(([a, b]) => {
        const len = b - a, p = new Float32Array(len), l = new Float32Array(len), gap = new Uint8Array(len); let last = -1;
        for (let i = 0; i < len; i++) { l[i] = db[a + i]; if (v(a + i)) { p[i] = midi[a + i]; if (last >= 0 && i - last > 1) for (let j = last + 1; j < i; j++) { p[j] = p[last] + (p[i] - p[last]) * (j - last) / (i - last); gap[j] = 1; } last = i; } }
        for (let i = last + 1; i < len; i++) p[i] = p[last];
        for (let i = 0; i < len; i++) if (gap[i]) l[i] = Math.min(l[i] - 9, t.ref - 14);
        return { a, len, pitch: smooth(median(p, 3), 3), loud: smooth(l, 3) };
      });
  }
  function tuningOffset(ph) { let s = 0, c = 0; for (const p of ph) { const sl = smooth(p.pitch, 14); for (let i = 4; i < p.len - 4; i++) { const v = Math.abs(sl[i + 4] - sl[i - 4]); if (v < 0.25) { const a = TAU * sl[i]; s += Math.sin(a); c += Math.cos(a); } } } const r = Math.hypot(s, c); return r > 20 ? Math.atan2(s, c) / TAU : 0; }

  /* split a phrase into notes: used to strike plucked instruments and to step fixed-pitch ones */
  function notesOf(p, off) {
    const m = smooth(median(p.pitch, 8), 5), n = p.len, ev = []; let cur = Math.round(m[0] - off), s = 0;
    const raw = new Int16Array(n); for (let i = 0; i < n; i++) { const v = m[i] - off; if (Math.abs(v - cur) > 0.62) cur = Math.round(v); raw[i] = cur; }
    let seg = []; for (let i = 1; i <= n; i++) if (i === n || raw[i] !== raw[s]) { seg.push({ a: s, b: i, m: raw[s] }); s = i; }
    const MIN = Math.round(0.085 * FPS);                                     // drop passing tones
    for (let guard = 0; guard < 400 && seg.length > 1; guard++) {
      let k = -1, w = MIN; seg.forEach((g, i) => { if (g.b - g.a < w) { w = g.b - g.a; k = i; } }); if (k < 0) break;
      const L = seg[k - 1], N = seg[k + 1]; const into = !L ? N : !N ? L : Math.abs(L.m - seg[k].m) <= Math.abs(N.m - seg[k].m) ? L : N;
      if (into === L) L.b = seg[k].b; else N.a = seg[k].a; seg.splice(k, 1);
      for (let i = seg.length - 1; i > 0; i--) if (seg[i].m === seg[i - 1].m) { seg[i - 1].b = seg[i].b; seg.splice(i, 1); }
    }
    // vibrato and gamaka swing around one note: fold A-B-A flickers back into A
    for (let guard = 0; guard < 400; guard++) {
      let k = -1, w = 0.21 * FPS; for (let i = 0; i < seg.length; i++) { const g = seg[i], L = seg[i - 1], N = seg[i + 1], d = g.b - g.a; if (d >= w) continue; const q = L && N && L.m === N.m ? Math.abs(L.m - g.m) : 9; if (q <= 2 && (q === 1 || d < 0.15 * FPS)) { w = d; k = i; } }
      if (k < 0) break; seg[k - 1].b = seg[k + 1].b; seg.splice(k, 2);
    }
    // slides into, out of and between notes are not notes of their own
    const S = q => q * FPS, dipBefore = g => { const lv = p.loud; let mn = 1e9; for (let i = Math.max(0, g.a - 6); i < Math.min(n, g.a + 6); i++) mn = Math.min(mn, lv[i]); let mx = -1e9; for (let i = g.a; i < g.b; i++) mx = Math.max(mx, lv[i]); return mx - mn > 6; };
    for (let i = 0; i < seg.length - 1; i++) { const g = seg[i], N = seg[i + 1]; if (g.b - g.a < S(0.16) && Math.abs(N.m - g.m) <= 2 && (i === 0 || dipBefore(g))) { N.a = g.a; seg.splice(i, 1); i--; } }
    if (seg.length > 1) { const g = seg[seg.length - 1], L = seg[seg.length - 2]; if (g.b - g.a < S(0.16) && Math.abs(L.m - g.m) <= 3) { L.b = g.b; seg.pop(); } }
    for (let i = 1; i < seg.length - 1; i++) { const g = seg[i], L = seg[i - 1], N = seg[i + 1]; if (g.b - g.a < S(0.115) && (g.m - L.m) * (N.m - g.m) > 0) { N.a = g.a; seg.splice(i, 1); i--; } }
    for (const g of seg) { const v = []; for (let i = g.a + ((g.b - g.a) >> 3); i < g.b; i++) v.push(m[i]); g.m = Math.round(pct(v, 0.5) - off); }
    for (let i = seg.length - 1; i > 0; i--) if (seg[i].m === seg[i - 1].m) { seg[i - 1].b = seg[i].b; seg.splice(i, 1); }
    // fresh syllables on the same note: a dip then a rise in loudness
    const l = p.loud;
    for (const g of seg) {
      let st = g.a, lowI = -1, low = 1e9, pk = -1e9; ev.push({ a: g.a, m: g.m });
      for (let i = g.a; i < g.b; i++) {
        if (l[i] > pk && lowI < 0) pk = l[i];
        if (l[i] < pk - 6 && l[i] < low) { low = l[i]; lowI = i; }
        if (lowI >= 0 && l[i] > low + 6 && i - st > MIN && g.b - i > MIN * 0.6) { ev.push({ a: lowI, m: g.m, again: true }); st = lowI; pk = l[i]; low = 1e9; lowI = -1; }
      }
    }
    ev.forEach((e, i) => { e.b = i + 1 < ev.length ? ev[i + 1].a : n; let pk = -200; for (let j = e.a; j < Math.min(e.b, e.a + 0.14 * FPS); j++) pk = Math.max(pk, l[j]); e.loud = pk; });
    return ev;
  }

  const SCALES = {
    chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], harmonic: [0, 2, 3, 5, 7, 8, 11],
    mohanam: [0, 2, 4, 7, 9], hindolam: [0, 3, 5, 8, 10], kalyani: [0, 2, 4, 6, 7, 9, 11], kharaharapriya: [0, 2, 3, 5, 7, 9, 10], mayamalavagowla: [0, 1, 4, 5, 7, 8, 11], hamsadhwani: [0, 2, 4, 7, 11]
  };
  function guessKey(t) {                          // Krumhansl-Kessler profiles
    const ph = phrases(t), off = tuningOffset(ph), h = new Float64Array(12);
    for (const p of ph) for (const e of notesOf(p, off)) h[((e.m % 12) + 12) % 12] += Math.min(e.b - e.a, FPS);
    const M = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], N = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
    const cor = (a, r) => { const ma = a.reduce((x, y) => x + y) / 12, mh = h.reduce((x, y) => x + y) / 12; let q = 0, u = 0, v = 0; for (let i = 0; i < 12; i++) { const x = a[i] - ma, y = h[(i + r) % 12] - mh; q += x * y; u += x * x; v += y * y; } return v ? q / Math.sqrt(u * v) : 0; };
    let best = { key: 0, scale: 'major', score: -2 }; for (let r = 0; r < 12; r++) { const a = cor(M, r), b = cor(N, r); if (a > best.score) best = { key: r, scale: 'major', score: a }; if (b > best.score) best = { key: r, scale: 'minor', score: b }; }
    return best;
  }

  function fitKey(t, scale) {                     // the tonic that best holds the sung notes inside a chosen scale
    const ph = phrases(t), off = tuningOffset(ph), h = new Float64Array(12), set = SCALES[scale] || SCALES.major; let lastM = 0;
    for (const p of ph) for (const e of notesOf(p, off)) { h[((e.m % 12) + 12) % 12] += Math.min(e.b - e.a, FPS); lastM = ((e.m % 12) + 12) % 12; }
    const sum = h.reduce((a, b) => a + b, 0) || 1; let best = 0, bs = -1; for (let r = 0; r < 12; r++) { let v = 0; for (const d of set) v += h[(r + d) % 12]; v += 0.35 * h[r] + 0.15 * h[(r + 7) % 12] + (r === lastM ? 0.08 * sum : 0); if (v > bs) { bs = v; best = r; } } return best;
  }

  /* ---------- the performance curve ---------- */
  function shape(track, inst, o = {}) {
    const ph = phrases(track), off = tuningOffset(ph), fixed = inst.bend === false;
    const all = []; ph.forEach(p => { for (let i = 0; i < p.len; i += 4) all.push(p.pitch[i]); });
    const med = pct(all, 0.5), [lo, hi] = inst.range, centre = inst.centre || (lo + hi) / 2;
    let shift = all.length ? 12 * Math.round((centre - med) / 12) : 0; shift += 12 * (o.octave || 0);
    const strength = clamp(o.correct || 0, 0, 1), scale = SCALES[o.scale] || SCALES.chromatic, key = o.key || 0, expr = clamp(o.expression || 0, 0, 1);
    const fold = m => { while (m > hi + 0.5) m -= 12; while (m < lo - 0.5) m += 12; return m; };
    const snap = m => { let b = 0, d = 99; for (let oct = -1; oct <= 1; oct++) for (const s of scale) { const q = 12 * (Math.floor((m - key) / 12) + oct) + key + s, e = Math.abs(q - m); if (e < d) { d = e; b = q; } } return b; };
    const refs = []; ph.forEach(p => { for (let i = 0; i < p.len; i += 2) refs.push(p.loud[i]); }); const ref = pct(refs, 0.93);
    let rnd = 7; const rand = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
    const out = ph.map(p => {
      const ev = notesOf(p, off), n = p.len, m = new Float32Array(n), rel = new Float32Array(n);
      for (let i = 0; i < n; i++) rel[i] = clamp(p.loud[i] - ref, -40, 6);
      if (fixed || strength > 0) for (const e of ev) e.target = (strength > 0 || !fixed) ? snap(e.m) : e.m;
      if (fixed) for (const e of ev) for (let i = e.a; i < e.b; i++) m[i] = e.target;
      else {
        m.set(p.pitch);
        if (strength > 0) { const cor = new Float32Array(n); for (const e of ev) { const mid = []; const a = e.a + Math.floor((e.b - e.a) * 0.2), b = e.b - Math.floor((e.b - e.a) * 0.15); for (let i = a; i < b; i++) mid.push(p.pitch[i]); const c = pct(mid, 0.5); for (let i = e.a; i < e.b; i++) cor[i] = (e.target - c) * strength; } const cs = smooth(cor, 7); for (let i = 0; i < n; i++) m[i] += cs[i]; }
        if (expr > 0 && inst.vibrato !== 0) {                               // vibrato on held notes that have none of their own, and soft scoops in
          const depth = (inst.vibrato || 0.22) * expr, slow = smooth(m, 16); let phs = 0, env = 0;
          for (const e of ev) {
            let v = 0; for (let i = e.a; i < e.b; i++) v += (m[i] - slow[i]) ** 2; const own = Math.sqrt(v / (e.b - e.a)), need = clamp(1 - own / 0.16, 0, 1), rate = 5.1 + rand() * 0.7; env = 0;
            for (let i = e.a; i < e.b; i++) { const st = Math.abs(slow[Math.min(n - 1, i + 8)] - slow[Math.max(0, i - 8)]) < 0.35, late = i - e.a > 0.22 * FPS, goal = st && late ? need : 0; env += (goal - env) * 0.018; phs += TAU * rate / FPS; m[i] += depth * env * Math.sin(phs); rel[i] += 1.4 * expr * env * Math.sin(phs + 0.6); }
          }
          const sc = Math.round(0.09 * FPS); for (let i = 0; i < Math.min(sc, n); i++) m[i] -= 0.9 * expr * (1 - i / sc) ** 2;
        }
      }
      let mean = 0; for (let i = 0; i < n; i++) mean += m[i]; mean /= n;    // keep every phrase inside the instrument's real range
      let sh = shift; const f = fold(mean + sh) - mean - sh; sh += Math.round(f / 12) * 12; for (let i = 0; i < n; i++) m[i] += sh;
      for (const e of ev) { e.midi = (e.target !== undefined && fixed ? e.target : e.m + off) + sh; e.rel = clamp(e.loud - ref, -30, 6); }
      return { t: p.a / FPS, len: n, midi: m, rel, notes: ev };
    });
    return { phrases: out, shift, tuning: off, duration: track.duration };
  }

  /* ---------- measuring a real instrument ---------- */
  const NB = 24, bandHz = []; for (let i = 0; i <= NB; i++) { const e0 = 21.4 * Math.log10(1 + 0.00437 * 90), e1 = 21.4 * Math.log10(1 + 0.00437 * 17500); bandHz.push((Math.pow(10, (e0 + (e1 - e0) * i / NB) / 21.4) - 1) / 0.00437); }
  const q8 = d => clamp(Math.round((d + 100) * 2.5), 0, 255);
  const UNQ = new Float32Array(256); for (let i = 1; i < 256; i++) UNQ[i] = db2a(i / 2.5 - 100);

  function frameSpectrum(x, sr, c, f0, nh, H, B, ph) {
    const L = Math.round(clamp(7 / f0, 0.018, 0.09) * sr), s = Math.round(c - L / 2); 
    const re = new Float64Array(L); let w0 = 0, w2 = 0;
    for (let i = 0; i < L; i++) { const w = 0.5 - 0.5 * Math.cos(TAU * (i + 0.5) / L), v = s + i >= 0 && s + i < x.length ? x[s + i] : 0; re[i] = v * w; w0 += w; }
    let tot = 0;
    for (let k = 1; k <= nh; k++) {
      const a = TAU * k * f0 / sr, cr = Math.cos(a), ci = -Math.sin(a), a0 = a * (L / 2 - 0.5); let zr = Math.cos(a0), zi = Math.sin(a0), r = 0, q = 0;
      for (let i = 0; i < L; i++) { const v = re[i]; r += v * zr; q += v * zi; const t = zr * cr - zi * ci; zi = zr * ci + zi * cr; zr = t; }
      const amp = 2 * Math.hypot(r, q) / w0; H[k - 1] = amp; tot += amp * amp; if (ph) ph[k - 1] = Math.atan2(q, r) + Math.PI / 2;
    }
    // noise is read midway between the partials, through a longer window whose side-lobes are far below it
    const Ln = Math.round(clamp(14 / f0, 0.03, 0.2) * sr), sn = Math.round(c - Ln / 2); let Nn = 2048; while (Nn < Ln * 1.2) Nn <<= 1;
    const rn = new Float64Array(Nn), inn = new Float64Array(Nn); w2 = 0;
    for (let i = 0; i < Ln; i++) { const a = TAU * (i + 0.5) / Ln, w = 0.35875 - 0.48829 * Math.cos(a) + 0.14128 * Math.cos(2 * a) - 0.01168 * Math.cos(3 * a); rn[i] = (sn + i >= 0 && sn + i < x.length ? x[sn + i] : 0) * w; w2 += w * w; }
    fft(Nn).run(rn, inn); const e = new Float64Array(NB), cnt = new Float64Array(NB); let b = 0;
    for (let i = 1; i < Nn / 2; i++) { const f = i * sr / Nn; if (f < bandHz[0]) continue; while (b < NB && f >= bandHz[b + 1]) b++; if (b >= NB) break; const p = f / f0, near = Math.abs(p - Math.round(p)); if (p > 0.6 ? near < 0.4 && Math.round(p) <= nh : p > 0.55) continue; e[b] += rn[i] * rn[i] + inn[i] * inn[i]; cnt[b]++; }
    let last = 0; for (let j = 0; j < NB; j++) { const psd = cnt[j] ? e[j] / cnt[j] / (w2 * sr) * 2 : last; last = psd; B[j] = Math.sqrt(psd * (bandHz[j + 1] - bandHz[j])); }
    return Math.sqrt(tot);
  }
  const DT = 0.01;                               // instrument frames are 10 ms apart
  /* one held note -> attack frames + sustain frames */
  function analyseNote(x, sr, midi, dyn, want = 78) {
    const f = hz(midi), tr = trackPitch(x, sr, { fmin: f * 0.86, fmax: f * 1.16, window: Math.max(0.03, 5 / f) }), pk = Math.max(...tr.db);
    let on = 0; while (on < tr.n && tr.db[on] < pk - 26) on++;
    const good = []; for (let i = on; i < tr.n; i++) if (!Number.isNaN(tr.midi[i]) && tr.db[i] > pk - 16) good.push(tr.midi[i]);
    if (good.length < 40) return null; const med = pct(good, 0.5);
    const atk = 14, t0 = on / FPS, end = (() => { let e = tr.n - 1; while (e > on && tr.db[e] < pk - 13) e--; return e / FPS - 0.06; })();
    const n = Math.min(atk + want, Math.floor((end - t0) / DT)); if (n < atk + 16) return null;
    const nh = clamp(Math.floor(Math.min(16500, sr * 0.45) / hz(med)), 1, 96), H = new Float64Array(nh), B = new Float64Array(NB), P = new Float64Array(nh);
    const nt = { midi: +med.toFixed(3), dyn, nh, n, atk, H: new Uint8Array(n * nh), B: new Uint8Array(n * NB), c: new Int8Array(n), a: new Int8Array(n) };
    const cents = i => { const j = clamp(Math.round((t0 + i * DT) * FPS), 0, tr.n - 1); return Number.isNaN(tr.midi[j]) ? med : clamp(tr.midi[j], med - 1, med + 1); };
    const lev = new Float32Array(n), cs = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const mi = cents(i); cs[i] = (mi - med) * 100; const c = (t0 + i * DT) * sr, tot = frameSpectrum(x, sr, c, hz(mi), nh, H, B, i === (n >> 1) ? P : null); lev[i] = 20 * Math.log10(tot + 1e-9);
      for (let k = 0; k < nh; k++) nt.H[i * nh + k] = q8(20 * Math.log10(H[k] / (tot + 1e-9) + 1e-9)); for (let b = 0; b < NB; b++) nt.B[i * NB + b] = q8(20 * Math.log10(B[b] / (tot + 1e-9) + 1e-9));
    }
    const ls = smooth(lev, 12), c2 = smooth(cs, 25); for (let i = 0; i < n; i++) { nt.a[i] = clamp(Math.round((lev[i] - ls[i]) * 10), -60, 60); nt.c[i] = i < atk ? 0 : clamp(Math.round((cs[i] - c2[i]) * 2), -120, 120); }
    nt.phase = Array.from(P, (p, k) => +((((p - (k + 1) * P[0] + (k + 1) * 0) % TAU) + TAU) % TAU).toFixed(2));
    return nt;
  }
  /* any solo recording -> instrument, so people can add the ones no open library has.
     Steady background (drone, hum, hiss) is measured in the gaps between phrases and taken out. */
  function learnNotes(x, sr, meta = {}) {
    const tr = trackPitch(x, sr, { fmin: meta.fmin || 70, fmax: meta.fmax || 1800 }), need = meta.conf || 0.86, runs = []; let s = -1;
    const ok = i => i < tr.n && !Number.isNaN(tr.midi[i]) && tr.conf[i] > need && tr.db[i] > tr.ref - 24 && (!meta.lo || tr.midi[i] > meta.lo) && (!meta.hi || tr.midi[i] < meta.hi);
    for (let i = 0; i <= tr.n; i++) { if (ok(i) && (s < 0 || Math.abs(tr.midi[i] - tr.midi[i - 1]) < 0.3)) { if (s < 0) s = i; } else { if (s >= 0 && i - s > 0.09 * FPS) runs.push([s + 3, i - 3]); s = ok(i) ? i : -1; } }
    const ldb = []; for (const [a, b] of runs) for (let i = a; i < b; i += 4) ldb.push(tr.db[i]); if (ldb.length < 60) return { error: 'short' };
    // quiet places: well below the playing, but not digital silence
    const live = []; for (let i = 0; i < tr.n; i++) if (tr.db[i] > -85) live.push(tr.db[i]); const lowLine = Math.min(pct(live, 0.12) + 2, pct(ldb, 0.5) - 9), quiet = []; for (let i = 20; i < tr.n - 20; i++) if (tr.db[i] > -85 && tr.db[i] <= lowLine) quiet.push(i);
    const bgAt = []; if (quiet.length > 40) for (let k = 0; k < 24; k++) bgAt.push(quiet[Math.floor((k + 0.5) / 24 * quiet.length)]);
    const split = pct(ldb, 0.5), cells = new Map();
    for (const [a, b] of runs) { let i = a; while (i < b) { const bin = Math.round(tr.midi[i] / 2) * 2, loud = tr.db[i] > split ? 1 : 0; let j = i, c = 0; while (j < b && Math.round(tr.midi[j] / 2) * 2 === bin) { c += tr.conf[j]; j++; } if (j - i >= 14) { const id = bin + '/' + loud; let q = cells.get(id); if (!q) cells.set(id, q = { bin, loud, seg: [] }); q.seg.push({ a: i, b: j, c: c / (j - i) + Math.min(0.06, (j - i) / 4000) }); } i = Math.max(j, i + 1); } }
    const notes = [];
    for (const c of cells.values()) {
      c.seg.sort((p, q) => q.c - p.c); const fr = []; for (const g of c.seg) { for (let i = g.a; i < g.b && fr.length < 96; i += 2) fr.push(i); if (fr.length >= 96) break; }
      if (fr.length < 14) continue; const n = fr.length, nh = clamp(Math.floor((meta.top || Math.min(15500, sr * 0.45)) / hz(c.bin + 1)), 1, 96), ms = fr.map(i => tr.midi[i]), mid = pct(ms, 0.5);
      const bh = new Float64Array(nh), bb = new Float64Array(NB); for (const i of bgAt) { const h = new Float64Array(nh), b = new Float64Array(NB); frameSpectrum(x, sr, i / FPS * sr, hz(mid), nh, h, b); for (let k = 0; k < nh; k++) bh[k] += h[k] * h[k] / bgAt.length; for (let k = 0; k < NB; k++) bb[k] += b[k] * b[k] / bgAt.length; }
      const nt = { midi: +mid.toFixed(2), dyn: c.loud ? 0.8 : 0.35, nh, n, atk: 0, H: new Uint8Array(n * nh), B: new Uint8Array(n * NB), c: new Int8Array(n), a: new Int8Array(n) };
      const raw = fr.map(i => { const h = new Float64Array(nh), b = new Float64Array(NB); frameSpectrum(x, sr, i / FPS * sr, hz(tr.midi[i]), nh, h, b); let tot = 0; for (let k = 0; k < nh; k++) { h[k] = Math.sqrt(Math.max(h[k] * h[k] - 1.4 * bh[k], h[k] * h[k] * 0.01)); tot += h[k] * h[k]; } tot = Math.sqrt(tot) + 1e-9; for (let k = 0; k < nh; k++) h[k] /= tot; for (let k = 0; k < NB; k++) b[k] = Math.sqrt(Math.max(b[k] * b[k] - 1.4 * bb[k], b[k] * b[k] * 0.02)) / tot; return [h, b]; });
      // noise between the partials also holds other players, so keep the quieter side of what was seen
      const nb = new Float64Array(NB); for (let k = 0; k < NB; k++) { nb[k] = pct(raw.map(r => r[1][k]), 0.35); if (bandHz[k + 1] < hz(mid) * 0.85) nb[k] = Math.min(nb[k], 0.0012); }   // rumble below the note is not the instrument
      for (let i = 0; i < n; i++) { for (let k = 0; k < nh; k++) { let v = 0, q = 0; for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) { v += raw[j][0][k]; q++; } nt.H[i * nh + k] = q8(20 * Math.log10(v / q + 1e-9)); } for (let k = 0; k < NB; k++) nt.B[i * NB + k] = q8(20 * Math.log10(Math.min(raw[i][1][k], nb[k] * 1.5) + 1e-9)); }
      notes.push(nt);
    }
    return notes.length < 2 ? { error: 'few' } : { notes, seconds: ldb.length * 4 / FPS };
  }
  function learn(x, sr, meta = {}) {
    const r = learnNotes(x, sr, meta); if (r.error) return r; const notes = r.notes.sort((a, b) => a.midi - b.midi || a.dyn - b.dyn), ms = notes.map(q => q.midi);
    return { id: meta.id || 'mine', name: meta.name || 'My instrument', kind: 'sustain', range: [Math.floor(Math.min(...ms)) - 2, Math.ceil(Math.max(...ms)) + 2], centre: Math.round(pct(ms, 0.5)), vibrato: 0.2, phase: [], notes, learned: true };
  }

  /* ---------- rendering ---------- */
  const aW = f => { const f2 = f * f; return 1.2589 * (148693636 * f2 * f2) / ((f2 + 424.36) * Math.sqrt((f2 + 11599.29) * (f2 + 544496.41)) * (f2 + 148693636)); };

  function renderSustain(inst, perf, total) {
    const HOP = 256, out = new Float32Array(total), CN = Math.ceil(total / HOP) + 2, KM = 96;
    const A = new Float32Array(CN * KM), F0 = new Float32Array(CN), NZ = new Float32Array(CN * NB);
    if (!inst._dyn) { const by = {}; for (const n of inst.notes) (by[n.dyn] = by[n.dyn] || []).push(n); inst._dyn = Object.keys(by).map(Number).sort((a, b) => a - b).map(d => ({ d, notes: by[d].sort((a, b) => a.midi - b.midi) })); }
    const layers = inst._dyn; let seed = 91; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const Hv = new Float32Array(KM), Bv = new Float32Array(NB), E = new Float32Array(KM + 2);
    const env = n => { if (n._env) return n._env; const e = new Float32Array(n.nh + 2); for (let k = 0; k < n.nh; k++) { let s = 0; for (let i = n.atk; i < n.n; i++) { const v = UNQ[n.H[i * n.nh + k]]; s += v * v; } e[k + 1] = 10 * Math.log10(s / (n.n - n.atk) + 1e-9); } const r = new Float32Array(n.nh + 2); for (let k = 1; k <= n.nh; k++) { let s = 0, w = 0; for (let j = Math.max(1, k - 2); j <= Math.min(n.nh, k + 2); j++) { const h = 3 - Math.abs(j - k); s += e[j] * h; w += h; } r[k] = s / w; } r[0] = r[1]; r[n.nh + 1] = r[n.nh]; return n._env = r; };
    const mix = (n, pos, w, f0) => {
      if (w <= 0.001) return; const i = Math.min(n.n - 1, Math.floor(pos)), j = Math.min(n.n - 1, i + 1), fr = pos - i, nh = n.nh, e = env(n), rat = f0 / hz(n.midi), ov = Math.max(nh, 1);
      for (let k = 1; k <= KM && k * f0 < 17500; k++) {
        const kk = Math.min(k, ov), p = Math.min(k * rat, nh + 1), a = Math.floor(p), d = (e[a] + (e[Math.min(nh + 1, a + 1)] - e[a]) * (p - a)) - e[kk];
        const h = UNQ[n.H[i * nh + kk - 1]] * (1 - fr) + UNQ[n.H[j * nh + kk - 1]] * fr; Hv[k - 1] += w * h * db2a(clamp(d, -12, 9)) * (k > ov ? db2a(-6 * (k - ov)) : 1);
      }
      for (let b = 0; b < NB; b++) Bv[b] += w * (UNQ[n.B[i * NB + b]] * (1 - fr) + UNQ[n.B[j * NB + b]] * fr);
    };
    const near = (ns, m) => { let i = 0; while (i < ns.length - 1 && ns[i + 1].midi <= m) i++; const a = ns[i], b = ns[Math.min(ns.length - 1, i + 1)]; return [a, b, a === b ? 0 : clamp((m - a.midi) / (b.midi - a.midi), 0, 1)]; };
    const REL = inst.release || 0.09, noiseAmt = inst.noise === undefined ? 1 : inst.noise;
    for (const p of perf.phrases) {
      const c0 = Math.max(0, Math.floor(p.t * SR / HOP)), dur = p.len / FPS, c1 = Math.min(CN - 1, Math.ceil((p.t + dur + REL * 2.5) * SR / HOP));
      let pos = 0, dir = 1, ni = 0, micro = 0;
      for (let c = c0; c <= c1; c++) {
        const t = c * HOP / SR - p.t, fi = clamp(t * FPS, 0, p.len - 1), i = Math.floor(fi), j = Math.min(p.len - 1, i + 1), fr = fi - i;
        let m = p.midi[i] + (p.midi[j] - p.midi[i]) * fr, rel = p.rel[i] + (p.rel[j] - p.rel[i]) * fr;
        while (ni + 1 < p.notes.length && p.notes[ni + 1].a / FPS <= t) { ni++; if (p.notes[ni].again || inst.bend === false) pos = Math.min(pos, 3); }
        const dyn = clamp(0.92 + rel / 26, 0, 1); let li = 0; while (li < layers.length - 1 && layers[li + 1].d <= dyn) li++; const L0 = layers[li], L1 = layers[Math.min(layers.length - 1, li + 1)], lw = L0 === L1 ? 0 : clamp((dyn - L0.d) / (L1.d - L0.d), 0, 1);
        const [a, b, w] = near(L0.notes, m), [a2, b2, w2] = near(L1.notes, m), f0 = hz(m), nn = Math.min(a.n, b.n, a2.n, b2.n), at = Math.min(a.atk, nn - 8);
        Hv.fill(0); Bv.fill(0); const q = clamp(pos, 0, nn - 1.001);
        mix(a, q, (1 - w) * (1 - lw), f0); mix(b, q, w * (1 - lw), f0); mix(a2, q, (1 - w2) * lw, f0); mix(b2, q, w2 * lw, f0);
        const g = w < 0.5 ? a : b, qi = Math.floor(q); micro += (g.a[Math.min(g.n - 1, qi)] / 10 - micro) * 0.5;
        pos += dir * HOP / SR / DT; if (pos >= nn - 1.01) { dir = -1; pos = nn - 1.02; } else if (dir < 0 && pos <= at + 2) dir = 1; else if (pos > at + 12 && rand() < 0.006) dir = -dir;
        // equal loudness from note to note, so the voice alone sets the level
        let lw2 = 0; for (let k = 1; k <= KM && k * f0 < 17500; k++) { const v = Hv[k - 1] * aW(k * f0); lw2 += v * v; } const norm = 0.16 / Math.sqrt(lw2 + 1e-9);
        let gain = norm * db2a(rel * 0.82 + micro * 0.7); const attack = clamp(t / 0.012, 0, 1), tail = t > dur ? Math.exp(-(t - dur) / REL * 2.6) : 1; gain *= attack * attack * (3 - 2 * attack) * tail; if (c === c1) gain = 0;
        for (let k = 0; k < KM; k++) A[c * KM + k] += Hv[k] * gain; for (let b3 = 0; b3 < NB; b3++) NZ[c * NB + b3] += Bv[b3] * gain * noiseAmt;
        F0[c] = hz(m + (inst.bend === false ? 0 : 0.6) * g.c[Math.min(g.n - 1, qi)] / 200);
      }
    }
    // harmonics
    const ct = new Float32Array(KM), st = new Float32Array(KM); for (let k = 0; k < KM; k++) { const a = inst.phase && inst.phase.length > k ? inst.phase[k] : (k * k * 0.37) % TAU; ct[k] = Math.cos(a); st[k] = Math.sin(a); }
    const cur = new Float64Array(KM), stp = new Float64Array(KM); let phi = 0;
    for (let c = 0; c < CN - 1; c++) {
      let f = F0[c] || F0[c + 1], g = F0[c + 1] || F0[c]; if (!f) continue; let K = 0;
      for (let k = 0; k < KM; k++) { const top = (k + 1) * Math.max(f, g), fade = top > 19500 ? 0 : 1, a = A[c * KM + k] * fade, b = A[(c + 1) * KM + k] * fade; cur[k] = a; stp[k] = (b - a) / HOP; if (a > 1e-6 || b > 1e-6) K = k + 1; }
      const base = c * HOP, df = (g - f) / HOP;
      for (let s = 0; s < HOP && base + s < total; s++) {
        phi += TAU * f / SR; f += df; const cr = Math.cos(phi), ci = Math.sin(phi); let zr = 1, zi = 0, sum = 0;
        for (let k = 0; k < K; k++) { const t = zr * cr - zi * ci; zi = zr * ci + zi * cr; zr = t; sum += cur[k] * (zi * ct[k] + zr * st[k]); cur[k] += stp[k]; }
        out[base + s] += sum;
      }
      if (phi > 1e4) phi %= TAU;
    }
    // breath and bow noise, shaped to the measured bands
    const N = 1024, F = fft(N), re = new Float64Array(N), im = new Float64Array(N), win = new Float64Array(N), bin = new Int16Array(N / 2 + 1).fill(-1), bw = new Float64Array(NB);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(TAU * i / N); { let b = 0; for (let i = 1; i <= N / 2; i++) { const f = i * SR / N; if (f < bandHz[0]) continue; while (b < NB && f >= bandHz[b + 1]) b++; if (b >= NB) break; bin[i] = b; bw[b]++; } }
    for (let c = 0; c < CN; c++) {
      let any = 0; for (let b = 0; b < NB; b++) any += NZ[c * NB + b]; if (any < 1e-6) continue; re.fill(0); im.fill(0);
      for (let i = 1; i < N / 2; i++) { const b = bin[i]; if (b < 0) continue; const mag = NZ[c * NB + b] * N / Math.sqrt(2 * (bw[b] || 1)) * 0.82, a = rand() * TAU; re[i] = mag * Math.cos(a); im[i] = mag * Math.sin(a); re[N - i] = re[i]; im[N - i] = -im[i]; }
      F.run(re, im, true); const s0 = c * HOP - N / 2; for (let i = 0; i < N; i++) { const p = s0 + i; if (p >= 0 && p < total) out[p] += re[i] * win[i]; }
    }
    return out;
  }

  function renderPluck(inst, perf, total) {
    const out = new Float32Array(total), S = inst.samples, REL = inst.release || 0.25, evs = [];
    for (const p of perf.phrases) p.notes.forEach((e, i) => evs.push({ p, e, t: p.t + e.a / FPS, end: p.t + e.b / FPS, last: i === p.notes.length - 1 }));
    evs.forEach((v, i) => {
      const next = evs[i + 1], m0 = v.e.midi, layers = [...new Set(S.map(s => s.dyn))].sort((a, b) => a - b), dyn = clamp(0.95 + v.e.rel / 26, 0, 1);
      const layer = layers.reduce((a, b) => Math.abs(b - dyn) < Math.abs(a - dyn) ? b : a), pool = S.filter(s => s.dyn === layer), gap = Math.min(...pool.map(s => Math.abs(s.midi - m0))), alike = pool.filter(s => Math.abs(s.midi - m0) < gap + 0.3), s = alike[i % alike.length];   // take turns, so repeats differ
      const x = s.data, ring = inst.ring ? 6 : 0, stop = inst.ring ? (next && next.e.midi === m0 ? next.t : v.end + ring) : next && next.t - v.end < 0.25 ? next.t : v.end + (v.last ? (inst.hang || 0.5) : 0), g = db2a(v.e.rel * 0.75) * s.gain, start = Math.round(v.t * SR);
      const stopS = Math.round(stop * SR), relS = REL * SR, bend = inst.bend !== false; let pos = 0, r = Math.pow(2, (m0 - s.midi) / 12) * s.sr / SR;
      for (let i2 = 0; ; i2++) {
        const q = start + i2; if (q >= total) break;
        if (bend && (i2 & 31) === 0) { const fi = clamp((q / SR - v.p.t) * FPS, v.e.a, v.e.b - 1), a = Math.floor(fi), b = Math.min(v.p.len - 1, a + 1); r = Math.pow(2, (v.p.midi[a] + (v.p.midi[b] - v.p.midi[a]) * (fi - a) - s.midi) / 12) * s.sr / SR; }
        const k = Math.floor(pos), f = pos - k; if (k + 2 >= x.length) break; let env = 1; if (q > stopS) { env = Math.exp(-(q - stopS) / relS * 4); if (env < 0.002) break; }
        const y0 = k ? x[k - 1] : 0, y1 = x[k], y2 = x[k + 1], y3 = x[k + 2], c1 = 0.5 * (y2 - y0), c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3, c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
        out[q] += (((c3 * f + c2) * f + c1) * f + y1) * g * env * (i2 < 24 ? i2 / 24 : 1); pos += r;
      }
    });
    return out;
  }

  let irCache = null;
  function room(x, amt) {
    const n = x.length, L = new Float32Array(n), R = new Float32Array(n); if (amt <= 0.001) { L.set(x); R.set(x); return [L, R]; }
    if (!irCache) {
      const len = Math.round(1.5 * SR); let sd = 1234; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647 * 2 - 1;
      irCache = [0, 1].map(ch => { const h = new Float32Array(len); let lp = 0; for (let i = 0; i < len; i++) { const t = i / SR, c = 0.25 + 0.6 * Math.min(1, t / 0.8); lp += (rnd() - lp) * (1 - c); if (t > 0.011) h[i] = lp * Math.exp(-t * 5.2) * Math.min(1, (t - 0.011) / 0.02); } for (const [ms, g] of [[13, .5], [19, .42], [27, .36], [37, .3], [49, .22]]) h[Math.round((ms + ch * 2.3) / 1000 * SR)] += g * (ch ? 1 : 0.92); let e = 0; for (const v of h) e += v * v; e = 1 / Math.sqrt(e); return h.map(v => v * e); });
    }
    let N = 1; while (N < n + irCache[0].length) N <<= 1; const F = fft(N), re = new Float64Array(N), im = new Float64Array(N), hr = new Float64Array(N), hi = new Float64Array(N);
    re.set(x); hr.set(irCache[0]); hi.set(irCache[1]); F.run(re, im); F.run(hr, hi);
    for (let k = 0; k < N; k++) { const a = re[k] * hr[k] - im[k] * hi[k], b = re[k] * hi[k] + im[k] * hr[k]; re[k] = a; im[k] = b; } F.run(re, im, true);
    for (let i = 0; i < n; i++) { L[i] = x[i] + re[i] * amt; R[i] = x[i] + im[i] * amt; } return [L, R];
  }
  function finish([L, R]) {
    let pk = 1e-6, e = 0, c = 0; for (let i = 0; i < L.length; i++) { const a = Math.max(Math.abs(L[i]), Math.abs(R[i])); if (a > pk) pk = a; if (a > 0.004) { e += L[i] * L[i]; c++; } }
    const rms = Math.sqrt(e / (c || 1)) + 1e-6, g = Math.min(0.13 / rms, 1.25 / pk), T = 0.72, lim = v => { const a = Math.abs(v); return a <= T ? v : Math.sign(v) * (T + (0.97 - T) * Math.tanh((a - T) / (0.97 - T))); };
    for (let i = 0; i < L.length; i++) { L[i] = lim(L[i] * g); R[i] = lim(R[i] * g); } return [L, R];
  }
  function render(track, inst, o = {}) {
    const perf = shape(track, inst, o), total = Math.ceil((track.duration + (inst.kind === 'pluck' ? 2.2 : 1.2)) * SR), dry = (inst.kind === 'pluck' ? renderPluck : renderSustain)(inst, perf, total);
    return { sr: SR, channels: finish(room(dry, (o.room === undefined ? 0.25 : o.room) * 0.9)), dry, perf };
  }

  /* ---------- files ---------- */
  function wav(ch, sr) { const n = ch[0].length, c = ch.length, b = new ArrayBuffer(44 + n * c * 2), v = new DataView(b), s = (p, t) => { for (let i = 0; i < t.length; i++) v.setUint8(p + i, t.charCodeAt(i)); }; s(0, 'RIFF'); v.setUint32(4, 36 + n * c * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, c, true); v.setUint32(24, sr, true); v.setUint32(28, sr * c * 2, true); v.setUint16(32, c * 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * c * 2, true); let p = 44; for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) { v.setInt16(p, clamp(Math.round(ch[k][i] * 32767), -32768, 32767), true); p += 2; } return b; }
  const b64 = u => { if (typeof Buffer !== 'undefined') return Buffer.from(u.buffer, u.byteOffset, u.byteLength).toString('base64'); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); };
  const unb64 = s => { if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64')); const d = atob(s), u = new Uint8Array(d.length); for (let i = 0; i < d.length; i++) u[i] = d.charCodeAt(i); return u; };
  const pack = m => { const { _dyn, notes, ...r } = m; return { ...r, notes: notes.map(({ _env, phase, H, B, c, a, ...q }) => ({ ...q, H: b64(H), B: b64(B), c: b64(new Uint8Array(c.buffer, c.byteOffset, c.length)), a: b64(new Uint8Array(a.buffer, a.byteOffset, a.length)) })) }; };
  const unpack = m => ({ ...m, notes: m.notes.map(q => { const c = unb64(q.c), a = unb64(q.a); return { ...q, H: unb64(q.H), B: unb64(q.B), c: new Int8Array(c.buffer, c.byteOffset, c.length), a: new Int8Array(a.buffer, a.byteOffset, a.length) }; }) });
  /* trim a decoded pluck recording to its strike and level it */
  function pluckSample(x, sr, midi, dyn) { let pk = 0; for (const v of x) if (Math.abs(v) > pk) pk = Math.abs(v); let s = 0; while (s < x.length && Math.abs(x[s]) < pk * 0.02) s++; s = Math.max(0, s - Math.round(sr * 0.002)); const d = x.subarray(s), n = Math.min(d.length, Math.round(sr * 0.5)); let e = 0; for (let i = 0; i < n; i++) e += d[i] * d[i]; return { midi, dyn, sr, data: d, gain: 0.13 / (Math.sqrt(e / n) + 1e-6) }; }

  return { SR, FPS, SCALES, trackPitch, phrases, notesOf, tuningOffset, guessKey, fitKey, shape, render, analyseNote, learnNotes, learn, pack, unpack, pluckSample, wav, unb64, hz, midiOf, resample, smooth, pct };
});
