/* Humming Bird sound engine. Turns a hummed or sung melody into a performance on any instrument.
   No dependencies. Runs in a web worker, in the page, and in Node.

   voice -> trackPitch()  pitch and loudness, 200 times a second
         -> shape()       phrases, notes, tuning, scale, harmony, timing, expression
         -> render*()     bowed/blown: rebuilt from measured partials and breath noise
                          struck/plucked: real recordings, re-struck on each note and bent with the voice
                          voice: your own voice moved onto pitch, vowels untouched (PSOLA) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Engine = factory();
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
    return m.filter(g => { let pk = -200; for (let i = g[0]; i < g[1]; i++) if (db[i] > pk) pk = db[i]; const L = g[1] - g[0]; return L >= 0.1 * FPS && pk > t.ref - (L < 0.2 * FPS ? 17 : 30); })
      .map(([a, b]) => {
        const len = b - a, p = new Float32Array(len), l = new Float32Array(len), gap = new Uint8Array(len); let last = -1;
        for (let i = 0; i < len; i++) { l[i] = db[a + i]; if (v(a + i)) { p[i] = midi[a + i]; if (last >= 0 && i - last > 1) for (let j = last + 1; j < i; j++) { p[j] = p[last] + (p[i] - p[last]) * (j - last) / (i - last); gap[j] = 1; } last = i; } }
        for (let i = last + 1; i < len; i++) p[i] = p[last];
        for (let i = 0; i < len; i++) if (gap[i]) l[i] = Math.min(l[i] - 9, t.ref - 14);
        unslip(p); return { a, len, pitch: smooth(median(p, 3), 3), loud: smooth(l, 3) };
      });
  }
  /* a stretch that jumps an octave and comes back is the listener slipping, not the singer */
  function unslip(p) {
    const cut = [0]; for (let i = 1; i < p.length; i++) if (Math.abs(p[i] - p[i - 1]) > 8) cut.push(i); if (cut.length < 2) return; cut.push(p.length);
    const mids = cut.slice(0, -1).map((a, k) => pct(p.subarray(a, cut[k + 1]), 0.5)), len = k => cut[k + 1] - cut[k]; let main = 0; for (let k = 1; k < mids.length; k++) if (len(k) > len(main)) main = k;
    for (let k = 0; k < mids.length; k++) { if (k === main || len(k) > 0.6 * FPS) continue; const d = 12 * Math.round((mids[k] - mids[main]) / 12); if (d && Math.abs(mids[k] - mids[main] - d) < 5) for (let i = cut[k]; i < cut[k + 1]; i++) p[i] -= d; }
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
    // a short note sung between two pitches is a scoop into its neighbour, not a semitone of its own
    for (let i = 0; i < seg.length; i++) { const g = seg[i]; if (g.b - g.a >= S(0.3) || seg.length < 2) continue; const v = []; for (let j = g.a; j < g.b; j++) v.push(m[j]); const c = pct(v, 0.5) - off, N = seg[i + 1], L = seg[i - 1]; if (N && Math.abs(N.m - g.m) === 1 && Math.abs(c - N.m) < 0.74 && !dipBefore(N)) { N.a = g.a; seg.splice(i, 1); i--; } else if (L && Math.abs(L.m - g.m) === 1 && Math.abs(c - L.m) < 0.74 && !dipBefore(g)) { L.b = g.b; seg.splice(i, 1); i--; } }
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
    /* One syllable is one note. The pitch often changes a moment before the voice dips and starts again, which would count twice, and the dip itself can hold a stray pitch. */
    const ends = () => ev.forEach((e, i) => { e.b = i + 1 < ev.length ? ev[i + 1].a : n; }), loudest = e => { let k = -200; for (let i = e.a; i < e.b; i++) k = Math.max(k, l[i]); return k; }; ends();
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i], L = ev[i - 1], N = ev[i + 1], d = e.b - e.a; let out = 0;       // 1: the note before lasts longer, 2: the note after starts sooner
      if (N && N.again && N.m === e.m && d < S(0.13)) out = L ? 1 : 2; else if (e.again && L && d < S(0.13)) out = 1; else if (L && N && d < S(0.115) && loudest(e) < Math.min(loudest(L), loudest(N)) - 3.5) out = 1; else if (!L && N && d < S(0.115) && loudest(e) < loudest(N) - 3) out = 2; else if (L && !N && d < S(0.13) && loudest(e) < loudest(L) - 4) out = 1;
      if (!out) continue; if (out === 2) { N.a = e.a; delete N.again; } else if (N && N.again && N.m === e.m && L.m !== e.m) delete N.again; else if (N && L.m === N.m) N.again = true; ev.splice(i, 1); i = Math.max(-1, i - 2); ends();
    }
    ev.forEach((e, i) => { e.b = i + 1 < ev.length ? ev[i + 1].a : n; let pk = -200; for (let j = e.a; j < Math.min(e.b, e.a + 0.14 * FPS); j++) pk = Math.max(pk, l[j]); e.loud = pk; });
    return ev;
  }

  const SCALES = {
    chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], harmonic: [0, 2, 3, 5, 7, 8, 11],
    mohanam: [0, 2, 4, 7, 9], hindolam: [0, 3, 5, 8, 10], kalyani: [0, 2, 4, 6, 7, 9, 11], kharaharapriya: [0, 2, 3, 5, 7, 9, 10], mayamalavagowla: [0, 1, 4, 5, 7, 8, 11], hamsadhwani: [0, 2, 4, 7, 11]
  };
  function guessKey(t) {
    const ph = phrases(t), off = tuningOffset(ph), h = new Float64Array(12);
    for (const p of ph) for (const e of notesOf(p, off)) h[((e.m % 12) + 12) % 12] += Math.min(e.b - e.a, FPS); return keyOf(h);
  }
  const keyOfNotes = notes => { const h = new Float64Array(12); for (const n of notes) h[((Math.round(n.midi) % 12) + 12) % 12] += Math.min(n.d, 1); return keyOf(h); };
  function keyOf(h) {                             // Krumhansl-Kessler profiles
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


  /* ---------- following a singer who has no band to lean on ----------
     Nobody sings like a clock: people drift, breathe late and hold what they like. This finds where the singer felt every beat, whether bars have 3 or 4 of them, and
     where bar one starts. It tries many readings side by side and keeps the one where long and loud notes fall in strong places, phrases begin where phrases begin,
     and the speed changes only gently. A breath may take as long as it wants.  map: [second of the take, beat], down: the beat bar one starts on */
  /* how clearly each note starts. A new syllable jumps in loudness and carries the rhythm; a change of pitch inside one often does not. at: 0 vague, 1 clear */
  function attacks(t, notes) {
    const db = smooth(t.db, 1), n = t.n, usual = t.ref; return notes.map((q, i) => {
      const f = Math.round(q.t * FPS), L = notes[i - 1]; let lo = 1e9, k = f; for (let j = Math.max(0, f - 24); j <= Math.min(n - 1, f + 14); j++) if (db[j] < lo - 0.01) { lo = db[j]; k = j; } lo = Math.max(lo, usual - 40); let hi = -1e9; for (let j = k; j < Math.min(n, k + 34); j++) hi = Math.max(hi, db[j]);
      const rise = hi - lo, step = L ? Math.min(1, Math.abs(q.midi - L.midi) / 3) : 1, hold = Math.min(1, q.d / 0.3); let at = clamp((rise - 2.5) / 11, 0, 1), when = q.t; if (at > 0.3) { let j = k; while (j < n - 1 && db[j] < lo + rise * 0.6) j++; if (Math.abs(j / FPS - q.t) < 0.13) when = j / FPS; }
      return { ...q, t: when, d: Math.max(0.06, q.d - (when - q.t)), at: Math.max(at, 0.16 + 0.34 * step * hold), vel: clamp(0.7 + (hi - usual) / 40, 0.2, 1) };
    });
  }
  const FEEL = { jit: 0.032, prop: 0.07, track: 0.22, down: 0, mid: 0.14, beat: 0.38, half: 0.564, quarter: 1.45, third: 1.31, len: 0.55, accent: 0.5, tempo: 0.0385, usual: 96, width: 0.26, empty: 0.16, three: 0.02, slack: 0.42, rest: 0.35, start: 0.73, same: 0.35, weak: 0.3, vague: 1.5 };
  function follow(notes, only) {
    const W = FEEL, N = [], vel = q => q.vel ?? 0.7, sure = q => q.at ?? 1; for (const q of notes.filter(q => q.d > 0.05).sort((a, b) => a.t - b.t)) { const L = N[N.length - 1]; if (L && q.t - L.t < 0.08) { if (sure(q) > sure(L)) N[N.length - 1] = q; } else N.push(q); } const n = N.length; if (n < 6) return null;
    const near = P => { let s = 0, c = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n && N[j].t - N[i].t < 4.2; j++) { const x = (N[j].t - N[i].t) / P, k = Math.round(x); if (!k) continue; const e = (x - k) * P / (0.03 + 0.0175 * k * P), w = sure(N[i]) * sure(N[j]) / Math.sqrt(k); s += w * Math.exp(-0.5 * e * e); c += w; } return c ? s / c : 0; }, cand = [];      // listening only nearby, so slow drift does not blur it
    for (let L = Math.log(0.3); L < Math.log(1.25); L += 0.02) cand.push([Math.exp(L), near(Math.exp(L))]);
    const per = new Set(); for (const [p] of cand.filter((c, i) => (!cand[i - 1] || c[1] >= cand[i - 1][1]) && (!cand[i + 1] || c[1] > cand[i + 1][1])).sort((a, b) => b[1] - a[1]).slice(0, 9)) for (const k of [1, 0.5, 2, 1.5, 2 / 3, 1 / 3, 3]) if (p * k > 0.345 && p * k < 1.1) per.add(Math.round(Math.log(p * k) / 0.04));
    const ioi = N.map((q, i) => i + 1 < n ? N[i + 1].t - q.t : q.d * 1.2), typ = Array.from(ioi).sort((a, b) => a - b)[n >> 1], gap = i => N[i].t - N[i - 1].t - N[i - 1].d, breath = i => gap(i) > 0.16 * typ + 0.09 || gap(i) > 0.22, usual = N.reduce((s, q) => s + vel(q), 0) / n; let best = null;
    for (const beats of only ? [only] : [4, 3]) {
      const B = beats * 12, bar = p => ((p % B) + B) % B, level = p => { const m = bar(p), s = m % 12; return m === 0 ? W.down : beats === 4 && m === 24 ? W.mid : s === 0 ? W.beat : s === 6 ? W.half : s === 3 || s === 9 ? W.quarter : W.third; };
      const begins = p => { const m = bar(p), b = (B - m) % B; return W.start * (m === 0 ? 0 : b <= 12 ? 0.34 : m <= 6 ? 0.4 : b <= B / 2 + (beats === 3 ? 6 : 0) ? 0.62 : 0.7); };
      const at = (p, i, P) => (W.weak + (1 - W.weak) * sure(N[i])) * level(p) * (0.45 + W.len * Math.min(2.5, ioi[i] / P) + W.accent * Math.max(0, (vel(N[i]) - usual) * 4));
      let beam = []; for (const k of per) { const P = Math.exp(k * 0.04), pr = W.tempo * n * 0.5 * (Math.log2(60 / P / W.usual) / W.width) ** 2; for (let p = 3 - B; p <= 0; p += 3) if (p % 6 === 0 || p === -3) beam.push({ p, P, P0: P, p0: bar(p), c: pr + begins(p) + at(p, 0, P), from: null }); }
      for (let i = 1; i < n && beam.length; i++) {
        const dt = N[i].t - N[i - 1].t, rest = breath(i), next = new Map(), jit = W.jit * Math.hypot(1 + W.vague * (1 - sure(N[i])), 1 + W.vague * (1 - sure(N[i - 1])));
        for (const h of beam) {
          const x = dt / h.P * 12, slack = rest ? W.slack * 12 + x * 0.15 : x * 0.3 + 2.2, hm = ((h.p % 12) + 12) % 12;
          for (let s = Math.max(3, Math.ceil(x - slack)); s <= Math.max(6, x + slack); s++) {
            const p = h.p + s, m = ((p % 12) + 12) % 12; if (m % 3 && m % 4) continue; if ((m === 4 || m === 8) && hm % 4 && s < 12) continue; if (m % 3 === 0 && m && (hm === 4 || hm === 8) && s < 12) continue;
            const want = s / 12 * h.P, err = dt - want, sg = rest ? Math.hypot(jit, W.prop * want, W.rest * h.P * (err > 0 ? 1 : 0.55)) : Math.hypot(jit, W.prop * want), skipped = Math.max(0, Math.floor((p - 1) / 12) - Math.floor(h.p / 12));
            const c = h.c + 0.5 * (err / sg) ** 2 + at(p, i, h.P) + (rest ? begins(p) * 0.7 + (bar(p) === h.p0 ? 0 : W.same) : 0) + W.empty * skipped * (rest ? 0.6 : 1), k2 = rest ? 0 : W.track * Math.min(1, s / 12), P = clamp(h.P * (1 - k2) + dt / s * 12 * k2, h.P0 * 0.72, h.P0 * 1.38), key = bar(p) * 1000 + Math.round(Math.log(P) / 0.03), q = next.get(key);
            if (!q || c < q.c) next.set(key, { p, P, P0: h.P0, p0: h.p0, c, from: h });
          }
        }
        beam = [...next.values()].sort((a, b) => a.c - b.c).slice(0, 260);
      }
      for (const h of beam) { const c = h.c + level(h.p) * 1.2 + (beats === 3 ? W.three * n : 0); if (!best || c < best.c) best = { c, h, beats }; }
    }
    if (!best) return null; const pos = [], pace = []; for (let h = best.h; h; h = h.from) { pos.unshift(h.p / 12); pace.unshift(h.P); }
    /* where each moment of the take belongs. Notes on the beat land on it, the ones between keep their own feel, and a late breath stretches the silence, never a word */
    const P = pct(pace, 0.5), kn = [], ok = (a, b) => { const r = (b[0] - a[0]) / (b[1] - a[1]) / P; return b[1] - a[1] > 0.2 && r > 0.7 && r < 1.42; };
    N.forEach((q, i) => {
      const rest = i > 0 && breath(i), on = Math.abs(pos[i] - Math.round(pos[i])) < 0.01, here = [q.t, pos[i]], L = kn[kn.length - 1];
      if (rest) { const e = N[i - 1].t + N[i - 1].d, b = Math.min(L[1] + (e - L[0]) / pace[i - 1], pos[i] - 0.08); if (e > L[0] + 0.02 && b > L[1] + 0.01) kn.push([e, b]); kn.push(here); return; }
      if (!L || (on && sure(q) > 0.35 && ok(L, here))) kn.push(here);
    });
    const z = kn[kn.length - 1], end = N[n - 1].t + N[n - 1].d; if (end > z[0] + 0.05) kn.push([end, z[1] + (end - z[0]) / pace[n - 1]]);
    const lead = kn[0][0] / P, by = lead - kn[0][1]; if (kn[0][0] > 0.01) kn.unshift([0, kn[0][1] - lead]);
    return { bpm: Math.round(60 / P), exact: 60 / P, beats: best.beats, map: kn.map(([t, b]) => [+t.toFixed(3), +(b + by).toFixed(4)]), down: +by.toFixed(4), pick: Math.max(0, -pos[0]), at: pos, notes: N, cost: best.c / n, sure: best.c / n < 1.02 };
  }
  /* read a map: seconds of the take to beats, or the other way with `back` */
  function along(map, x, back) { const i = back ? 1 : 0, o = 1 - i; let k = 0; while (k < map.length - 2 && x >= map[k + 1][i]) k++; const a = map[k], b = map[k + 1], w = b[i] - a[i]; return w > 1e-6 ? a[o] + (x - a[i]) / w * (b[o] - a[o]) : a[o]; }

  /* the tempo of something hummed without a click, and where its beat falls. Notes: {t, d}. */
  function findTempo(notes) {
    const N = notes.filter(n => n.d > 0.05).sort((a, b) => a.t - b.t); if (N.length < 5) return null; const w = N.map((n, i) => Math.sqrt(Math.min(1, i + 1 < N.length ? N[i + 1].t - n.t : n.d)));
    const sum = w.reduce((a, b) => a + b, 0), vec = per => { let c = 0, s = 0; N.forEach((n, i) => { const a = TAU * n.t / per; c += w[i] * Math.cos(a); s += w[i] * Math.sin(a); }); return [Math.hypot(c, s) / sum, Math.atan2(s, c)]; };
    let best = null; for (let bpm = 56; bpm <= 176; bpm += 0.25) { const q = 60 / bpm, a = vec(q), b = vec(q / 2), c = vec(q / 3), d = vec(q / 4), pr = Math.exp(-0.5 * (Math.log2(bpm / 100) / 0.42) ** 2), sc = (0.95 * a[0] + 0.75 * Math.max(b[0], c[0] * 0.8) + 0.25 * d[0]) * (0.55 + 0.45 * pr); if (!best || sc > best.score) best = { bpm, score: sc, phase: a[1] / TAU * q, on: a[0], half: b[0] }; }
    const q = 60 / best.bpm; let first = N[0].t, off = ((best.phase % q) + q) % q; const near = Math.round((first - off) / q) * q + off;   // the beat closest to the first note
    return { bpm: Math.round(best.bpm), exact: best.bpm, beatAt: near, sure: best.on > 0.35 || best.half > 0.55 };
  }

  /* ---------- the performance curve ---------- */
  const snapTo = (m, scale, key) => { let b = 0, d = 99; for (let oct = -1; oct <= 1; oct++) for (const s of scale) { const q = 12 * (Math.floor((m - key) / 12) + oct) + key + s, e = Math.abs(q - m); if (e < d) { d = e; b = q; } } return b; };
  const stepBy = (m, steps, scale, key) => { const L = scale.length, pc = (((m - key) % 12) + 12) % 12; let i = scale.indexOf(pc); if (i < 0) i = 0; const base = m - pc, j = i + steps, oc = Math.floor(j / L); return base + 12 * oc + scale[((j % L) + L) % L]; };
  /* follow the song's tempo and pull note starts onto the beat, stretching the curve between them so slides stay whole */
  function warp(p, o) {
    const st = o.stretch || 1, sn = o.grid ? o.snap || 0 : 0, go = o.map ? t => along(o.map, t) * o.beat : t => t * st; for (const e of p.notes) e.from = p.t + e.a / FPS; p.from = p.t; p.to = p.t + p.len / FPS;
    if (!sn && !o.map && Math.abs(st - 1) < 1e-4) return p; const at = o.origin || 0, src = [], dst = []; let last = -1;
    for (const e of p.notes) { const abs = at + go(p.t + e.a / FPS), q = sn ? abs + (Math.round(abs / o.grid) * o.grid - abs) * sn : abs; let d = q - at; if (dst.length && d < last + 0.06) d = last + 0.06; src.push(e.a); dst.push(d); last = d; }
    src.push(p.len); dst.push(Math.max(last + 0.06, go(p.t + p.len / FPS) + dst[dst.length - 1] - go(p.t + src[src.length - 2] / FPS)));
    const t0 = dst[0], n = Math.max(4, Math.round((dst[dst.length - 1] - t0) * FPS)), midi = new Float32Array(n), rel = new Float32Array(n); let k = 0;
    for (let i = 0; i < n; i++) { const t = t0 + i / FPS; while (k < dst.length - 2 && t >= dst[k + 1]) k++; const u = clamp(src[k] + (t - dst[k]) / (dst[k + 1] - dst[k]) * (src[k + 1] - src[k]), 0, p.len - 1), a = Math.floor(u), b = Math.min(p.len - 1, a + 1), f = u - a; midi[i] = p.midi[a] + (p.midi[b] - p.midi[a]) * f; rel[i] = p.rel[a] + (p.rel[b] - p.rel[a]) * f; }
    p.notes.forEach((e, i) => { e.a = clamp(Math.round((dst[i] - t0) * FPS), 0, n - 1); e.b = clamp(Math.round((dst[i + 1] - t0) * FPS), e.a + 1, n); }); return { t: t0, len: n, midi, rel, notes: p.notes, from: p.from, to: p.to };
  }
  /* A hum is full of things nobody means: a shaky pitch, scoops into notes, a sagging end, a trembling loudness. A voice hides them, a violin does not.
     So the instrument plays the tune the way its player would. It lands on each note, moves between notes at its own pace, and keeps only what was clearly meant:
     long slides, and swings of more than about half a semitone. Players of the Indian instruments and the erhu live on slides, so they keep smaller ones too. */
  const GLIDE = { violin: 0.055, viola: 0.06, cello: 0.065, doublebass: 0.07, erhu: 0.1, sarangi: 0.1, nadaswaram: 0.08, shehnai: 0.08, bansuri: 0.07, trombone: 0.085, choir: 0.08, veena: 0.06, sitar: 0.05, synthlead: 0.05 }, SLIDES = ['erhu', 'sarangi', 'nadaswaram', 'shehnai', 'bansuri', 'veena', 'sitar'];
  function played(p, ev, inst, raw) {
    const n = p.len, slides = SLIDES.includes(inst.id), pluck = inst.kind === 'pluck', G0 = GLIDE[inst.id] || 0.035, sm = smooth(p.pitch, 5), slow = smooth(raw, 14), m = new Float32Array(n), rel = new Float32Array(n), [lo, hi] = slides ? [0.2, 0.55] : [0.55, 1.2], ease = u => { const v = clamp(u, 0, 1); return v * v * (3 - 2 * v); };
    const info = ev.map(e => { const L = e.b - e.a, mid = p.pitch.subarray(e.a + Math.floor(L * 0.2), Math.max(e.a + Math.floor(L * 0.2) + 1, e.b - Math.floor(L * 0.15))); return { c: pct(mid, 0.5), lev: pct(raw.subarray(e.a, e.b), 0.7), L }; });
    let sum = 0, all = 0; info.forEach(q => { sum += q.lev * q.L; all += q.L; }); const even = sum / all;
    ev.forEach((e, k) => {
      const q = info[k], first = k === 0 || pluck, last = k === ev.length - 1, zoneA = (slides ? 0.05 : first ? 0.14 : 0.1) * FPS, zoneB = (slides ? 0.05 : last ? 0.17 : 0.1) * FPS, level = even + (q.lev - even) * 0.6; q.level = level;
      for (let i = e.a; i < e.b; i++) {
        const d = sm[i] - q.c, w = ease((i - e.a - zoneA) / 12) * ease((e.b - i - zoneB) / 12); m[i] = e.target + d * ease((Math.abs(d) - lo) / (hi - lo)) * w;
        rel[i] = level + clamp((slow[i] - q.lev) * 0.45, -8, 2) + (q.L > 0.6 * FPS ? 0.9 * Math.sin(Math.PI * (i - e.a) / q.L) : 0);
      }
    });
    for (let k = 1; k < ev.length; k++) {
      const e = ev[k - 1], f = ev[k], at = f.a, gap = f.target - e.target, A = info[k - 1], B = info[k]; let dip = 0; { let low = 99; for (let i = Math.max(0, at - 14); i < Math.min(n, at + 14); i++) low = Math.min(low, raw[i]); dip = Math.min(A.lev, B.lev) - low; }
      const cut = f.again || !gap ? 9 : dip > 5 ? 6 : Math.abs(gap) > 5 ? 3.5 : 1.5; for (let i = Math.max(0, at - 24); i < Math.min(n, at + 24); i++) rel[i] -= cut * Math.exp(-(((i - at + 2) / (cut > 5 ? 6 : 5)) ** 2));
      if (!gap) continue; let l = at, r = at; const span = Math.abs(B.c - A.c) * 0.22; while (l > e.a + 4 && Math.abs(sm[l] - A.c) > span) l--; while (r < f.b - 4 && Math.abs(sm[r] - B.c) > span) r++;
      const long = (r - l) / FPS > (slides ? 0.13 : 0.24) && dip < 5, T = long ? Math.min(r - l, 0.6 * FPS) : pluck ? 0 : G0 * FPS * (Math.abs(gap) > 5 ? 0.6 : 0.8 + 0.07 * Math.abs(gap)), mid = long ? (l + r) / 2 : at; if (T < 2) continue;
      const a = Math.max(Math.round(mid - T / 2), Math.round((e.a + e.b) / 2)), b = Math.min(Math.round(mid + T / 2), Math.round((f.a + f.b) / 2)), y0 = m[Math.max(e.a, a - 1)], y1 = m[Math.min(f.b - 1, b)]; for (let i = a; i < b; i++) m[i] = y0 + (y1 - y0) * ease((i - a + 0.5) / (b - a));
    }
    return { m, rel: smooth(rel, 2), info };
  }
  /* ---------- the tune as a list of notes, for correcting it by hand ----------
     a, b: start and end in seconds of the take.  m: the note that was sung.  set: the note it should be instead.
     again: starts afresh on the same note.  o: where it was sung, once its length was changed.  add: a note nobody sang.  lev: louder or softer, in dB */
  function readNotes(track, o = {}) {
    const ph = phrases(track), off = tuningOffset(ph), scale = SCALES[o.scale] || SCALES.chromatic, key = o.key || 0, line = []; for (const p of ph) { const s = smooth(p.pitch, 4), q = []; for (let i = 0; i < p.len; i += 8) q.push([+((p.a + i) / FPS).toFixed(3), +(s[i] - off).toFixed(2)]); line.push(q); }
    const notes = o.notes ? o.notes.map(n => ({ ...n })) : ph.flatMap(p => notesOf(p, off).map(e => ({ a: +((p.a + e.a) / FPS).toFixed(3), b: +((p.a + e.b) / FPS).toFixed(3), m: e.m, ...(e.again ? { again: 1 } : {}) })));
    return { off, line, notes: notes.map(n => ({ ...n, to: n.set ?? snapTo(n.m, scale, key) })) };
  }
  /* those notes as phrases the players can play. What was sung inside each note stays, moved along with it */
  function fromNotes(track, notes, ph, off) {
    const F = Math.max(track.n, ...notes.map(n => Math.ceil(n.b * FPS) + 1)), P = new Float32Array(F).fill(NaN), L = new Float32Array(F).fill(-200), louds = []; for (const p of ph) { P.set(p.pitch, p.a); L.set(p.loud, p.a); for (let i = 0; i < p.len; i += 2) louds.push(p.loud[i]); }
    const usual = louds.length ? pct(louds, 0.6) : -20, N = notes.map(n => ({ ...n, i: Math.round(n.a * FPS), j: Math.max(Math.round(n.a * FPS) + 6, Math.round(n.b * FPS)) })).sort((x, y) => x.i - y.i), out = []; N.forEach((n, k) => { if (N[k + 1]) n.j = Math.max(n.i + 4, Math.min(n.j, N[k + 1].i)); });
    for (let k = 0; k < N.length;) {
      const g = [N[k++]]; while (k < N.length && N[k].i - g[g.length - 1].j <= 4) { g[g.length - 1].j = N[k].i; g.push(N[k++]); } const a = g[0].i, len = g[g.length - 1].j - a, pitch = new Float32Array(len), loud = new Float32Array(len);
      const ev = g.map(n => {
        const [x, y] = n.o ? [Math.round(n.o[0] * FPS), Math.round(n.o[1] * FPS)] : n.add ? [0, 0] : [n.i, n.j], ps = [], ls = []; for (let i = Math.max(x, 0); i < Math.min(y, F); i++) if (P[i] === P[i]) { ps.push(P[i]); ls.push(L[i]); } const c = ps.length ? pct(ps, 0.5) : n.m + off, lv = ls.length ? pct(ls, 0.7) : usual;
        for (let i = n.i; i < n.j; i++) { const own = i >= x && i < y && P[i] === P[i]; pitch[i - a] = own ? P[i] : c; loud[i - a] = (own ? L[i] : lv - 14 * Math.max(0, (i - n.j + 14) / 14)) + (n.lev || 0); }
        return { a: n.i - a, b: n.j - a, m: n.m, again: !!n.again, set: n.set, loud: lv + (n.lev || 0) };
      }); out.push({ a, len, pitch, loud, ev });
    } return out;
  }
  /* The same tune a little different, as a player would the second time round: passing notes, turns, and an answer where the tune rests.
     much: 1 for light touches, 2 for a solo.  beat: seconds of the take */
  function vary(track, o) {
    const { notes, off } = readNotes(track, o), scale = SCALES[o.scale] || SCALES.major, key = o.key || 0, much = o.vary || 1, q = o.beat || 0.5, out = []; void off; let sd = 11 + much * 7; const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647, step = (m, n) => stepBy(m, n, scale, key), put = (a, b, set, extra) => out.push({ a: +a.toFixed(3), b: +b.toFixed(3), m: set, set, add: 1, ...extra });
    notes.forEach((n, i) => {
      const N = notes[i + 1], L = (n.b - n.a) / q, rest = N ? (N.a - n.b) / q : 0, jump = N && rest < 0.3 ? N.to - n.to : 0, keep = b => out.push({ ...n, set: n.to, b: +b.toFixed(3), o: n.o || [n.a, n.b], to: undefined }), play = much > 1 ? 0.8 : 0.5;
      if (Math.abs(jump) >= 3 && L >= 0.85 && r() < play) { const d = Math.sign(jump), k = Math.abs(jump) >= 5 && L >= 1.4 ? 2 : 1, w = q * (k > 1 ? 0.5 : 0.25) * (L > 2 ? 1.5 : 1), first = step(n.to, d), second = step(n.to, 2 * d); keep(n.b - w); if (k > 1 && second !== N.to) { put(n.b - w, n.b - w / 2, first); put(n.b - w / 2, n.b, second); } else put(n.b - w, n.b, first); }
      else if (L >= 1.6 && r() < play) { const w = q * 0.25, at = n.a + Math.max(q, (n.b - n.a) * 0.5); keep(at); put(at, at + w, step(n.to, 1)); put(at + w, at + 2 * w, n.to); put(at + 2 * w, at + 3 * w, step(n.to, -1)); if (n.b - at - 3 * w > 0.09) put(at + 3 * w, n.b, n.to); }
      else if (much > 1 && L >= 0.8 && L < 1.6 && r() < 0.45) { const h = (n.a + n.b) / 2; keep(h); put(h, h + (n.b - h) / 2, step(n.to, 1)); put(h + (n.b - h) / 2, n.b, n.to); }
      else keep(n.b);
      if (much > 1 && rest >= 1.1) { const w = q * 0.5, k = Math.min(4, Math.floor((rest - 0.4) * 2)); let m = step(n.to, 2); for (let x = 0; x < k; x++) { put(n.b + q * 0.25 + x * w, n.b + q * 0.25 + (x + 0.92) * w, m, { lev: -4 }); m = step(m, -1); } }
    }); return out;
  }
  function shape(track, inst, o = {}) {
    const sung = phrases(track), off = tuningOffset(sung), ph = o.notes ? fromNotes(track, o.notes, sung, off) : sung, fixed = inst.bend === false;
    const all = []; sung.forEach(p => { for (let i = 0; i < p.len; i += 4) all.push(p.pitch[i]); });
    const med = pct(all, 0.5), [lo, hi] = inst.range, centre = inst.centre || (lo + hi) / 2;
    let shift = all.length ? 12 * Math.round((centre - med) / 12) : 0; shift += 12 * (o.octave || 0);
    // a melody that would sit at the very top of the instrument sounds shrill, so it goes down an octave when there is room
    if (all.length && !(o.octave > 0) && pct(all, 0.93) + shift > Math.max(lo + 0.76 * (hi - lo), centre + 9) && med + shift - 12 >= centre - 9 && pct(all, 0.07) + shift - 12 >= lo - 0.5) shift -= 12;
    const strength = clamp(o.correct || 0, 0, 1), skill = clamp(strength / 0.5, 0, 1), scale = SCALES[o.scale] || SCALES.chromatic, key = o.key || 0, expr = clamp(o.expression || 0, 0, 1);
    const fold = m => { while (m > hi + 0.5) m -= 12; while (m < lo - 0.5) m += 12; return m; };
    const snap = m => snapTo(m, scale, key);
    const refs = []; sung.forEach(p => { for (let i = 0; i < p.len; i += 2) refs.push(p.loud[i]); }); const ref = pct(refs, 0.93);
    let rnd = 7; const rand = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
    const out = ph.map(p => {
      const ev = p.ev || notesOf(p, off), n = p.len, hand = !!p.ev, m = new Float32Array(n), rel = new Float32Array(n);
      for (let i = 0; i < n; i++) rel[i] = clamp(p.loud[i] - ref, -40, 6);
      if (fixed || strength > 0 || hand) for (const e of ev) e.target = e.set ?? (strength > 0 ? snap(e.m) : hand && !fixed ? e.m + off : e.m);
      const pl = skill > 0 ? played(p, ev, inst, rel) : null; if (pl) for (let i = 0; i < n; i++) rel[i] += (pl.rel[i] - rel[i]) * skill;
      if (fixed) for (const e of ev) for (let i = e.a; i < e.b; i++) m[i] = e.target;
      else {
        m.set(p.pitch);
        if (strength > 0 || hand) {
          const cor = new Float32Array(n), tgt = new Float32Array(n); for (const e of ev) { const mid = []; const a = e.a + Math.floor((e.b - e.a) * 0.2), b = e.b - Math.floor((e.b - e.a) * 0.15); for (let i = a; i < b; i++) mid.push(p.pitch[i]); const c = pct(mid, 0.5); for (let i = e.a; i < e.b; i++) { cor[i] = (e.target - c) * (e.set !== undefined ? 1 : Math.min(1, strength / 0.75)); tgt[i] = e.target; } }
          const cs = smooth(cor, 7); for (let i = 0; i < n; i++) { m[i] += cs[i]; if (pl) m[i] += (pl.m[i] - m[i]) * skill; }
          if (strength > 0.75) { const h = (strength - 0.75) / 0.25, ts = smooth(tgt, 2); for (let i = 0; i < n; i++) m[i] += (ts[i] - m[i]) * h; }   // the last quarter of the dial is the hard, robotic tune
        }
        if (expr > 0 && inst.vibrato !== 0) {                               // vibrato on held notes that have none of their own, and soft scoops in
          const depth = (inst.vibrato || 0.22) * Math.min(1.25, expr * 2.4), slow = smooth(m, 16); let phs = 0, env = 0;
          for (const e of ev) {
            let v = 0; for (let i = e.a; i < e.b; i++) v += (m[i] - slow[i]) ** 2; const own = Math.sqrt(v / (e.b - e.a)), need = clamp(1 - own / 0.16, 0, 1), rate = 5.1 + rand() * 0.7; env = 0;
            for (let i = e.a; i < e.b; i++) { const st = Math.abs(slow[Math.min(n - 1, i + 8)] - slow[Math.max(0, i - 8)]) < 0.35, late = i - e.a > 0.2 * FPS && e.b - i > 0.05 * FPS, goal = st && late ? need : 0; env += (goal - env) * 0.022; phs += TAU * rate * (1 + 0.05 * Math.sin(i * 0.011 + rate * 9)) / FPS; m[i] += depth * env * Math.sin(phs); rel[i] += 2.4 * Math.min(0.5, expr) * env * Math.sin(phs + 0.6); }
          }
          const sc = Math.round(0.09 * FPS); for (let i = 0; i < Math.min(sc, n); i++) m[i] -= 0.9 * expr * (1 - 0.5 * skill) * (1 - i / sc) ** 2;
        }
      }
      let mean = 0; for (let i = 0; i < n; i++) mean += m[i]; mean /= n;    // keep every phrase inside the instrument's real range
      let sh = shift; const f = fold(mean + sh) - mean - sh; sh += Math.round(f / 12) * 12; for (let i = 0; i < n; i++) m[i] += sh;
      if (o.harmony) { const hs = SCALES[o.harmonyScale] || (scale.length === 12 ? SCALES.major : scale), add = new Float32Array(n); for (const e of ev) { const at = snapTo(e.target !== undefined ? e.target : e.m + off, hs, key); e.add = stepBy(at, o.harmony, hs, key) - at; for (let i = e.a; i < e.b; i++) add[i] = e.add; } const as = fixed ? add : smooth(add, 5); for (let i = 0; i < n; i++) m[i] += as[i]; }
      for (const e of ev) { e.midi = (e.target !== undefined && (fixed || strength > 0 || hand) ? e.target : e.m + off) + sh + (e.add || 0); e.rel = clamp(e.loud - ref, -30, 6); if (pl) e.rel += (pl.info[ev.indexOf(e)].level - e.rel) * skill; }
      return warp({ t: p.a / FPS, len: n, midi: m, rel, notes: ev }, o);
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

  /* The recordings were made with the microphone right at the instrument, where a bow or a reed is much sharper than from a seat in the room.
     This is how much softer each one is a few steps back, in decibels around 3 kHz, where ears are most sensitive. */
  const SEAT = { violin: 6, viola: 3.5, cello: 2.5, erhu: 4, sarangi: 3, nadaswaram: 5, shehnai: 6, harmonica: 6.5, bagpipe: 5.5, oboe: 2.5, trumpet: 3, sopranosax: 2.5, altosax: 2, tenorsax: 2, accordion: 3, harmonium: 3, organ: 2, flute: 1.5, recorder: 1.5, choir: 1.5, synthlead: 2.5, squarelead: 2 };
  const seat = (f, d) => { const o = Math.log2(f / 3300), u = clamp((f - 4200) / 6000, 0, 1); return -d * Math.max(Math.exp(-o * o / 0.9), 0.95 * u * (2 - u)); };
  function renderSustain(inst, perf, total) {
    const HOP = 256, out = new Float32Array(total), CN = Math.ceil(total / HOP) + 2, KM = 96;
    const A = new Float32Array(CN * KM), F0 = new Float32Array(CN), NZ = new Float32Array(CN * NB);
    if (!inst._dyn) { const by = {}; for (const n of inst.notes) (by[n.dyn] = by[n.dyn] || []).push(n); inst._dyn = Object.keys(by).map(Number).sort((a, b) => a - b).map(d => ({ d, notes: by[d].sort((a, b) => a.midi - b.midi) })); }
    const layers = inst._dyn; let seed = 91; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const Hv = new Float32Array(KM), Bv = new Float32Array(NB);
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
    const away = SEAT[inst.id] || 0, far = new Float32Array(400), farB = new Float32Array(NB).fill(1); for (let i = 0; i < 400; i++) far[i] = db2a(seat(Math.max(30, i * 50), away)); for (let b = 0; b < NB; b++) farB[b] = db2a(seat(Math.sqrt(bandHz[b] * bandHz[b + 1]), away) * 1.25);
    const REL = inst.release || 0.09, noiseAmt = inst.noise === undefined ? 1 : inst.noise;
    for (const p of perf.phrases) {
      const c0 = Math.max(0, Math.floor(p.t * SR / HOP)), dur = p.len / FPS, c1 = Math.min(CN - 1, Math.ceil((p.t + dur + REL * 2.5) * SR / HOP));
      let pos = 0, dir = 1, ni = 0, micro = 0;
      for (let c = c0; c <= c1; c++) {
        const t = c * HOP / SR - p.t, fi = clamp(t * FPS, 0, p.len - 1), i = Math.floor(fi), j = Math.min(p.len - 1, i + 1), fr = fi - i;
        let m = p.midi[i] + (p.midi[j] - p.midi[i]) * fr, rel = p.rel[i] + (p.rel[j] - p.rel[i]) * fr;
        while (ni + 1 < p.notes.length && p.notes[ni + 1].a / FPS <= t) { ni++; if (p.notes[ni].again || inst.bend === false) pos = Math.min(pos, 3); }
        const dyn = clamp(0.66 + rel / 28, 0, 1); let li = 0; while (li < layers.length - 1 && layers[li + 1].d <= dyn) li++; const L0 = layers[li], L1 = layers[Math.min(layers.length - 1, li + 1)], lw = L0 === L1 ? 0 : clamp((dyn - L0.d) / (L1.d - L0.d), 0, 1);
        const [a, b, w] = near(L0.notes, m), [a2, b2, w2] = near(L1.notes, m), f0 = hz(m), nn = Math.min(a.n, b.n, a2.n, b2.n), at = Math.min(a.atk, nn - 8);
        Hv.fill(0); Bv.fill(0); const q = clamp(pos, 0, nn - 1.001);
        mix(a, q, (1 - w) * (1 - lw), f0); mix(b, q, w * (1 - lw), f0); mix(a2, q, (1 - w2) * lw, f0); mix(b2, q, w2 * lw, f0);
        const g = w < 0.5 ? a : b, qi = Math.floor(q); micro += (g.a[Math.min(g.n - 1, qi)] / 10 - micro) * 0.5;
        pos += dir * HOP / SR / DT; if (pos >= nn - 1.01) { dir = -1; pos = nn - 1.02; } else if (dir < 0 && pos <= at + 2) dir = 1; else if (pos > at + 12 && rand() < 0.006) dir = -dir;
        if (away) { for (let k = 1; k <= KM && k * f0 < 17500; k++) { const u = k * f0 / 50, a3 = Math.floor(u); Hv[k - 1] *= far[a3] + (far[a3 + 1] - far[a3]) * (u - a3); } for (let b3 = 0; b3 < NB; b3++) Bv[b3] *= farB[b3]; }
        // equal loudness from note to note, so the voice alone sets the level
        let lw2 = 0; for (let k = 1; k <= KM && k * f0 < 17500; k++) { const v = Hv[k - 1] * aW(k * f0); lw2 += v * v; } const norm = 0.16 / Math.sqrt(lw2 + 1e-9);
        let gain = norm * db2a(rel * 0.82 + micro * 0.7); const attack = clamp(t / (inst.attack || 0.012), 0, 1), tail = t > dur ? Math.exp(-(t - dur) / REL * 2.6) : 1; gain *= attack * attack * (3 - 2 * attack) * tail; if (c === c1) gain = 0;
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

  function plan(inst, perf) {                    // which recording each note will use, so only those are ever decoded
    const S = inst.samples, evs = [];
    for (const p of perf.phrases) p.notes.forEach((e, i) => evs.push({ p, e, t: p.t + e.a / FPS, end: p.t + e.b / FPS, last: i === p.notes.length - 1 }));
    const layers = [...new Set(S.map(s => s.dyn))].sort((a, b) => a - b);
    evs.forEach((v, i) => { const m0 = v.e.midi, dyn = clamp(0.8 + v.e.rel / 28, 0, 1), layer = layers.reduce((a, b) => Math.abs(b - dyn) < Math.abs(a - dyn) ? b : a), pool = S.filter(s => s.dyn === layer), gap = Math.min(...pool.map(s => Math.abs(s.midi - m0))), alike = pool.filter(s => Math.abs(s.midi - m0) < gap + 0.3); v.s = S.indexOf(alike[i % alike.length]); });   // take turns, so repeats differ
    return evs;
  }
  function renderPluck(inst, perf, total) {
    const out = new Float32Array(total), REL = inst.release || 0.25, evs = plan(inst, perf);
    evs.forEach((v, i) => {
      const next = evs[i + 1], m0 = v.e.midi, s = inst.samples[v.s]; if (!s.data) return;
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

  /* a small wooden room or, with more seconds, a hall, as an impulse for the mixer. Browsers only accept one at the exact rate the computer plays sound at,
     so it is made once at our own rate and converted. The gain keeps the room equally loud at every rate. */
  function roomIR(rate = SR, secs = 1.5) {
    if (rate !== SR) return roomIR(SR, secs).map(h => resample(h, SR, rate).map(v => v * SR / rate));
    const sr = SR, len = Math.round(secs * sr); let sd = 1234; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647 * 2 - 1;
    return [0, 1].map(ch => { const h = new Float32Array(len); let lp = 0; for (let i = 0; i < len; i++) { const t = i / sr, c = 0.25 + 0.6 * Math.min(1, t / 0.8); lp += (rnd() - lp) * (1 - c); if (t > 0.011) h[i] = lp * Math.exp(-t * 6.9 / secs * 1.1) * Math.min(1, (t - 0.011) / 0.02); } for (const [ms, g] of [[13, .5], [19, .42], [27, .36], [37, .3], [49, .22]]) h[Math.round((ms + ch * 2.3) / 1000 * sr)] += g * (ch ? 1 : 0.92); let e = 0; for (const v of h) e += v * v; e = 1 / Math.sqrt(e); return h.map(v => v * e); });
  }
  /* Studio-grade change of sample rate. Browsers do this crudely when a sound and the speakers disagree (highs fade and grit creeps in),
     so every part is converted here first. Polyphase windowed sinc, 60 taps, about 80 dB clean. `ring` is for loops: the end leads into the start. */
  const banks = {}; const gcd = (a, b) => b ? gcd(b, a % b) : a;
  function rate(chs, from, to, ring) {
    if (from === to) return chs; const g = gcd(from, to), L = to / g, M = from / g, H = 30, T = H * 2, cut = Math.min(1, to / from), id = from + '>' + to; let tb = banks[id];
    if (!tb) {
      if (L > 2000) return chs.map(x => resample(x, from, to)); tb = banks[id] = new Float32Array(L * T); const B = 8, I0 = x => { let s = 1, t = 1; for (let k = 1; k < 30; k++) { t *= (x / 2 / k) ** 2; s += t; } return s; }, w0 = I0(B);
      for (let p = 0; p < L; p++) { let s = 0; for (let j = 0; j < T; j++) { const d = j - H + 1 - p / L, a = Math.PI * d * cut, u = d / H, h = Math.abs(u) >= 1 ? 0 : (Math.abs(a) < 1e-9 ? 1 : Math.sin(a) / a) * I0(B * Math.sqrt(1 - u * u)) / w0; tb[p * T + j] = h; s += h; } for (let j = 0; j < T; j++) tb[p * T + j] /= s; }
    }
    return chs.map(x => {
      const N = x.length, n = ring ? Math.round(N * L / M) : Math.ceil(N * L / M), z = new Float32Array(N + T * 2), y = new Float32Array(n); z.set(x, T); if (ring) for (let i = 0; i < T; i++) { z[i] = x[((i - T) % N + N) % N]; z[N + T + i] = x[i % N]; }
      let c = 0, p = 0; for (let i = 0; i < n; i++) { const o = c + T - H + 1, q = p * T; let s = 0; for (let j = 0; j < T; j++) s += z[o + j] * tb[q + j]; y[i] = s; p += M; while (p >= L) { p -= L; c++; } } return y;
    });
  }
  /* the club "pump": the sound ducks on every beat and breathes back in. `at` is where the beat falls, in seconds */
  function pump(chs, sr, beat, amount, at = 0) {
    if (!amount) return chs; const n = beat * sr, dip = 0.006 * sr; for (const x of chs) { let ph = ((-at * sr) % n + n) % n; for (let i = 0; i < x.length; i++) { const u = Math.min(1, ph / (n * 0.72)), g = 1 - amount * (1 - u * u * (3 - 2 * u)), down = n - ph; x[i] *= down < dip ? 1 - amount + (g - 1 + amount) * down / dip : g; if (++ph >= n) ph -= n; } } return chs;
  }
  /* same loudness for every stem, so volume faders start from a fair place */
  function level(chs, target = 0.11) {
    let e = 0, c = 0, pk = 1e-6; for (const x of chs) for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > pk) pk = a; } const gate = pk * 0.02; for (const x of chs) for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > gate) { e += x[i] * x[i]; c++; }
    const g = Math.min(target / (Math.sqrt(e / (c || 1)) + 1e-6), 1.15 / pk), T = 0.75; for (const x of chs) for (let i = 0; i < x.length; i++) { const v = x[i] * g, a = Math.abs(v); x[i] = a <= T ? v : Math.sign(v) * (T + (0.97 - T) * Math.tanh((a - T) / (0.97 - T))); } return chs;
  }
  function ensemble(inst, perf, total) {         // several players, never quite together
    const N = inst.voices, L = new Float32Array(total), R = new Float32Array(total); let sd = 77; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647 * 2 - 1;
    for (let v = 0; v < N; v++) { const det = (v - (N - 1) / 2) * (inst.spread || 0.07) + rnd() * 0.02, late = 0.012 + v * 0.009, ph = rnd() * 6, one = { phrases: perf.phrases.map(p => { const m = new Float32Array(p.len); for (let i = 0; i < p.len; i++) m[i] = p.midi[i] + det + 0.05 * Math.sin(i / FPS * (3.1 + v * 0.7) + ph); return { ...p, t: p.t + late, midi: m, rel: p.rel }; }) }, y = renderSustain(inst, one, total), pan = N > 1 ? v / (N - 1) : 0.5, gl = Math.cos((0.15 + 0.7 * pan) * Math.PI / 2), gr = Math.sin((0.15 + 0.7 * pan) * Math.PI / 2); for (let i = 0; i < total; i++) { L[i] += y[i] * gl; R[i] += y[i] * gr; } }
    return [L, R];
  }
  const voiceOf = (inst, perf, total) => inst.play ? inst.play(perf, total) : inst.kind === 'pluck' ? [renderPluck(inst, perf, total)] : inst.voices > 1 ? ensemble(inst, perf, total) : [renderSustain(inst, perf, total)];
  const tailOf = inst => inst.kind === 'pluck' ? (inst.ring ? 3 : 2) : 0.4 + (inst.release || 0.09) * 3;
  const endOf = perf => perf.phrases.reduce((e, p) => Math.max(e, p.t + p.len / FPS), 0);
  function render(track, inst, o = {}) { const perf = o.perf || shape(track, inst, o), total = Math.ceil((endOf(perf) + tailOf(inst)) * SR); return { sr: SR, channels: level(voiceOf(inst, perf, total)), perf }; }

  /* notes given as {t, d, midi, vel}: chords, bass lines. Each lane is one player. */
  function perfOf(notes) { return { phrases: notes.map(n => { const len = Math.max(4, Math.round(n.d * FPS)), midi = new Float32Array(len).fill(n.midi), rel = new Float32Array(len).fill(n.vel || -6); return { t: n.t, len, midi, rel, notes: [{ a: 0, b: len, m: n.midi, midi: n.midi, rel: n.vel || -6 }] }; }) }; }
  function renderNotes(inst, lanes, secs) { if (inst.voices > 2 && lanes.length > 2) inst = Object.assign(Object.create(inst), { voices: 2 }); const total = Math.ceil((secs + tailOf(inst)) * SR); let out = null; /* a chord already has several players */ for (const l of lanes) { if (!l.length) continue; const y = voiceOf(inst, perfOf(l), total); if (!out) out = y; else y.forEach((c, k) => { const d = out[k] || out[0]; for (let i = 0; i < total; i++) d[i] += c[i]; }); } return { sr: SR, channels: level(out || [new Float32Array(total)]) }; }

  /* ---------- your own voice, moved onto pitch (pitch-synchronous overlap-add, so vowels keep their shape) ---------- */
  const VOICE = { id: 'voice', kind: 'voice', range: [0, 127], vibrato: 0 };
  const biquad = (x, sr, type, f, g = 0, Q = 0.707) => {      // the usual cookbook filters, in place
    const w = TAU * Math.min(f, sr * 0.45) / sr, A = Math.pow(10, g / 40), c = Math.cos(w), al = Math.sin(w) / 2 / Q, s = 2 * Math.sqrt(A) * al, [b0, b1, b2, a0, a1, a2] = type === 'hp' ? [(1 + c) / 2, -1 - c, (1 + c) / 2, 1 + al, -2 * c, 1 - al] : type === 'peak' ? [1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A] : [A * (A + 1 + (A - 1) * c + s), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - s), A + 1 - (A - 1) * c + s, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - s];
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < x.length; i++) { const v = x[i], y = (b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y; } return x;
  };
  /* Fans, traffic, hiss: learn the sound of the room from the quietest moments, then turn it down between and behind the words. */
  function cleanVoice(x) {
    const N = 2048, H = 512, K = N / 2 + 1, F = fft(N), n = Math.ceil(x.length / H) + 3, win = Float64Array.from({ length: N }, (_, i) => Math.sin(Math.PI * (i + 0.5) / N)), re = new Float64Array(N), im = new Float64Array(N), out = new Float32Array(x.length + 2 * N), look = f => { let e = 0; for (let i = 0; i < N; i++) { const v = x[f * H + i - N + H] || 0; re[i] = v * win[i]; im[i] = 0; e += v * v; } return e / N; };
    const en = new Float64Array(n), some = []; for (let f = 0; f < n; f++) en[f] = look(f); for (let f = 0; f < n; f++) if (en[f] > 1e-10) some.push(en[f]); if (some.length < 20) return Float32Array.from(x);
    const floor = pct(some, 0.08) * 2.5, loud = pct(some, 0.9), quiet = []; for (let f = 0; f < n; f++) if (en[f] > 1e-10 && en[f] <= floor) quiet.push(f); if (loud / floor < 3 || quiet.length < 4) return Float32Array.from(x);          // no pauses to learn from
    const take = quiet.length > 160 ? quiet.filter((_, i) => i % Math.ceil(quiet.length / 160) === 0) : quiet, noise = new Float64Array(K); for (const f of take) { look(f); F.run(re, im); for (let k = 0; k < K; k++) noise[k] += re[k] * re[k] + im[k] * im[k]; } for (let k = 0; k < K; k++) noise[k] = noise[k] / take.length + 1e-14; const nz = Float64Array.from(noise, (_, k) => { let s = 0, c = 0; for (let j = Math.max(0, k - 2); j <= Math.min(K - 1, k + 2); j++) { s += noise[j]; c++; } return s / c; });
    const G = new Float64Array(K).fill(1), g = new Float64Array(K), s2 = new Float64Array(K); for (let f = 0; f < n; f++) {
      look(f); F.run(re, im); for (let k = 0; k < K; k++) { const p = re[k] * re[k] + im[k] * im[k], pr = Math.max(p / nz[k] - 1, 0), xi = 0.86 * s2[k] / nz[k] + 0.14 * pr; let v = xi / (1 + xi); v = Math.max(0.09, v); s2[k] = v * v * p; g[k] = v; }
      for (let k = 0; k < K; k++) { const a = g[Math.max(0, k - 1)], c = g[Math.min(K - 1, k + 1)], v = (a + 2 * g[k] + c) / 4; G[k] = v > G[k] ? G[k] + (v - G[k]) * 0.8 : G[k] + (v - G[k]) * 0.45; re[k] *= G[k]; im[k] *= G[k]; if (k && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; } }
      F.run(re, im, true); const o = f * H; for (let i = 0; i < N; i++) out[o + i] += re[i] * win[i] * 0.5;
    } return out.slice(N - H, N - H + x.length);
  }
  /* What a studio does to a singer: less boom, more words, tamed "s" sounds, and an even level. `k` is how much, 0 to 1 */
  function polishVoice(x, sr, k) {
    if (!(k > 0)) return x; biquad(x, sr, 'hp', 60 + 40 * k); biquad(x, sr, 'peak', 300, -3 * k, 0.9); biquad(x, sr, 'peak', 3300, 3.6 * k, 0.8); biquad(x, sr, 'shelf', 9500, 4.5 * k);
    const es = biquad(biquad(Float32Array.from(x), sr, 'hp', 5400), sr, 'hp', 5400), n = x.length, q = ms => Math.exp(-1 / (ms * 0.001 * sr)), a1 = q(1), r1 = q(60), a2 = q(6), r2 = q(120), some = []; for (let i = 0; i + 1024 < n; i += 1024) { let e = 0; for (let j = 0; j < 1024; j++) e += x[i + j] ** 2; some.push(Math.sqrt(e / 1024)); } const usual = Math.max(1e-5, pct(some, 0.75)); let e1 = 0, e2 = 0, m = 1;
    for (let i = 0; i < n; i++) { const h = Math.abs(es[i]), v = Math.abs(x[i]); e1 = h > e1 ? h + (e1 - h) * a1 : h + (e1 - h) * r1; e2 = v > e2 ? v + (e2 - v) * a2 : v + (e2 - v) * r2; const lim = usual * 0.42, ds = e1 > lim ? Math.pow(lim / e1, 0.75 * k) - 1 : 0, over = e2 / (usual * 1.1), c = over > 1 ? Math.pow(over, -0.6 * k) : over > 0.12 ? Math.pow(over, -0.22 * k) : 1; m += (c - m) * 0.01; x[i] = (x[i] + es[i] * ds) * m; } return x;
  }
  function renderVoice(x, sr, track, o = {}) {
    const all = []; phrases(track).forEach(p => { for (let i = 0; i < p.len; i += 4) all.push(p.pitch[i]); }); const me = { ...VOICE, centre: pct(all, 0.5) }, perf = shape(track, me, { ...o, snap: 0, stretch: 1, map: undefined }), N = x.length, F = track.n;
    const src = new Float32Array(F), tgt = new Float32Array(F), ph = phrases(track), cut = o.notes ? new Uint8Array(F) : null; ph.forEach(p => { for (let i = 0; i < p.len && p.a + i < F; i++) { if (!Number.isNaN(track.midi[p.a + i])) src[p.a + i] = p.pitch[i]; if (cut) cut[p.a + i] = 1; } }); for (const q of perf.phrases) { const a = Math.round(q.t * FPS); for (let i = 0; i < q.len && a + i < F; i++) { if (src[a + i]) tgt[a + i] = q.midi[i]; if (cut) cut[a + i] = 0; } } for (let i = 0; i < F; i++) if (src[i] && !tgt[i]) tgt[i] = src[i];
    const y = highpass(x, sr, 75), marks = [], per = []; let pos = 0, was = false; const U = Math.round(sr * 0.005), at = t => clamp(Math.round(t / sr * FPS), 0, F - 1);
    while (pos < N) {
      const f = at(pos); if (!src[f]) { marks.push(pos); per.push(0); pos += U; was = false; continue; } const T = sr / hz(src[f]);
      if (was) { const prev = marks[marks.length - 1], R = Math.round(T * 0.18), h = Math.round(T * 0.5); let best = -Infinity, bp = pos; for (let c = pos - R; c <= pos + R; c += 2) { let s = 0; for (let j = -h; j <= h; j += 3) s += (y[prev + j] || 0) * (y[c + j] || 0); if (s > best) { best = s; bp = c; } } pos = bp; }
      else { let best = -1, bp = pos; for (let c = pos; c < pos + T && c < N; c++) { const a = Math.abs(y[c]); if (a > best) { best = a; bp = c; } } pos = bp; }
      marks.push(pos); per.push(T); pos += Math.max(20, Math.round(T)); was = true;
    }
    // where each moment of the take lands once tempo and beat are followed
    const timed = shape(track, me, o), st = o.stretch || 1, kn = [[0, 0]]; for (const p of timed.phrases) { for (const e of p.notes) kn.push([(p.t + e.a / FPS) * sr, e.from * sr]); kn.push([(p.t + p.len / FPS) * sr, p.to * sr]); }
    const lastK = kn[kn.length - 1]; kn.push([lastK[0] + Math.max(0, N - lastK[1]) * st + 1, N]); for (let i = 1; i < kn.length; i++) { kn[i][0] = Math.max(kn[i][0], kn[i - 1][0] + 1); kn[i][1] = Math.max(kn[i][1], kn[i - 1][1]); }
    let kk = 0; const from = t => { while (kk < kn.length - 2 && t >= kn[kk + 1][0]) kk++; const [a, b] = kn[kk], [c, d] = kn[kk + 1]; return b + clamp((t - a) / (c - a), 0, 1) * (d - b); };
    const M = Math.ceil(kn[kn.length - 1][0]), out = new Float32Array(M), w = new Float32Array(M), gn = new Float32Array(Math.ceil(M / 64) + 2); let ts = 0, k = 0;
    while (ts < M) {
      const sp = from(ts); while (k < marks.length - 1 && Math.abs(marks[k + 1] - sp) <= Math.abs(marks[k] - sp)) k++; const T = per[k] || U, h = Math.round(T), m = marks[k], c = Math.round(ts);
      for (let j = -h; j <= h; j++) { const p = c + j; if (p < 0 || p >= M) continue; const g = 0.5 + 0.5 * Math.cos(Math.PI * j / h); out[p] += (y[m + j] || 0) * g; w[p] += g; }
      const f = at(m); ts += per[k] ? T / Math.pow(2, clamp(tgt[f] - src[f], -24, 24) / 12) : U;
    }
    // tidy up: quiet room noise down between phrases, even out the loud and soft words
    const lv = new Float32Array(F); for (let i = 0; i < F; i++) lv[i] = track.db[i]; const sl = smooth(lv, 10), g = new Float32Array(F); for (let i = 0; i < F; i++) g[i] = cut && cut[i] ? 0 : sl[i] < track.gate - 2 ? 0.06 : db2a(clamp((track.ref - sl[i]) * 0.45, -3, 8)); const gs = smooth(g, 8);
    kk = 0; for (let i = 0; i < gn.length; i++) gn[i] = from(i * 64); for (let i = 0; i < M; i++) { const z = i >> 6, sp = gn[z] + (gn[z + 1] - gn[z]) * (i & 63) / 64, u = clamp(sp / sr * FPS, 0, F - 1.001), a = Math.floor(u); out[i] = (w[i] > 0.05 ? out[i] / Math.max(w[i], 0.5) : 0) * (gs[a] + ((gs[a + 1] || gs[a]) - gs[a]) * (u - a)); }
    polishVoice(out, sr, o.polish || 0); return { sr, channels: level([out]), perf: timed };
  }

  /* words or a hum? A closed mouth keeps nearly everything above 1.5 kHz in. Returns how much gets out, in dB, on the brighter half of the notes */
  function openness(x, sr, t) {
    const y = biquad(biquad(Float32Array.from(x), sr, 'hp', 1500), sr, 'hp', 1500), H = Math.round(sr * 0.05), out = []; for (let a = 0; a + H < x.length; a += H) { const f = Math.min(t.n - 1, Math.round((a + H / 2) / sr * FPS)); if (t.midi[f] !== t.midi[f] || t.db[f] < t.ref - 18) continue; let e = 1e-12, h = 1e-12; for (let i = a; i < a + H; i++) { e += x[i] * x[i]; h += y[i] * y[i]; } out.push(10 * Math.log10(h / e)); }
    return out.length ? pct(out, 0.7) : -40;
  }
  /* ---------- drums ---------- */
  function renderHits(kit, hits, secs) {
    const total = Math.ceil(secs * SR), L = new Float32Array(total), R = new Float32Array(total), turn = {};
    hits.slice().sort((a, b) => a.t - b.t).forEach((h, i, all) => {
      const lane = kit.lanes.find(l => l.id === h.lane) || kit.lanes.find(l => l.as === h.lane); if (!lane) return; const v = clamp(h.vel === undefined ? 0.8 : h.vel, 0.05, 1), dy = [...new Set(lane.hits.map(s => s.dyn))].reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a), pool = lane.hits.filter(s => s.dyn === dy && s.data); if (!pool.length) return;
      const s = pool[(turn[lane.id] = (turn[lane.id] || 0) + 1) % pool.length], x = s.data, st = Math.round(h.t * SR), g = Math.pow(v, 1.3) * (lane.gain || 1) * s.gain * 0.8, p = 0.5 + (lane.pan || 0) / 2, gl = Math.cos(p * Math.PI / 2) * g, gr = Math.sin(p * Math.PI / 2) * g; let cut = Infinity;
      if (lane.choke) { const n = all.slice(i + 1).find(q => { const l = kit.lanes.find(l => l.id === q.lane); return l && l.choke === lane.choke; }); if (n) cut = Math.round((n.t - h.t) * SR); }
      for (let j = 0; j < x.length; j++) { const q = st + j; if (q < 0) continue; const f = j > cut ? Math.exp(-(j - cut) / (SR * 0.02)) : 1; if (f < 0.01) break; const o = q < total ? q : h.wrap ? q % total : -1; if (o < 0) break; L[o] += x[j] * gl * f; R[o] += x[j] * gr * f; }
    }); return { sr: SR, channels: level([L, R], 0.1) };
  }
  /* "boots and cats" -> kick, hat, snare */
  function beatbox(input, sr) {
    const x = resample(input, sr, 22050), R = 22050, H = 110, n = Math.floor(x.length / H) - 1, e = new Float32Array(n), lo = highpass(x, R, 40), lp = new Float32Array(x.length), hp = highpass(highpass(x, R, 4200), R, 4200); let a = 0, b = 0; const c = 1 - Math.exp(-TAU * 230 / R); for (let i = 0; i < x.length; i++) { a += (lo[i] - a) * c; b += (a - b) * c; lp[i] = b; }
    for (let i = 0; i < n; i++) { let s = 0; for (let j = i * H; j < (i + 1) * H; j++) s += x[j] * x[j]; e[i] = 10 * Math.log10(s / H + 1e-9); }
    const q = Math.exp(-TAU * 4200 / R), HG = ((1 + q) / (2 * q)) ** 4, floor = pct(e, 0.2), top = pct(e, 0.99), hits = []; let last = -99;
    for (let i = 4; i < n - 4; i++) { const before = Math.min(e[i - 2], e[i - 3], e[i - 4]), now = Math.max(e[i], e[i + 1], e[i + 2]); if (now - before > 9 && now > Math.max(floor + 10, top - 26) && i - last > 16) { let s = i; while (s > i - 4 && e[s - 1] > before + 3) s--; last = i; const p = s * H, W = Math.round(R * 0.07); let E = 1e-9, l = 0, h = 0; for (let j = p; j < p + W && j < x.length; j++) { E += x[j] * x[j]; l += lp[j] * lp[j]; h += hp[j] * hp[j]; } let d = i; const pk = Math.max(...e.slice(i, i + 12)); while (d < n && e[d] > pk - 16) d++; const len = (d - s) * H / R, ls = l / E, hs = h * HG / E; hits.push({ t: p / R, vel: clamp(1 + (pk - top) / 26, 0.25, 1), lane: ls > 0.22 && hs < 0.35 ? 'kick' : hs > 0.4 ? (len > 0.16 ? 'open' : 'hat') : 'snare' }); } }
    return hits;
  }

  /* ---------- chords that fit a tune ---------- */
  function triads(key, scaleName) {
    let sc = SCALES[scaleName] || SCALES.major; if (sc.length !== 7) { const fit = n => sc.length === 12 ? (n === 'major' ? 1 : 0) : sc.filter(d => SCALES[n].includes(d)).length; sc = SCALES[['major', 'minor', 'harmonic', 'kalyani', 'kharaharapriya', 'mayamalavagowla'].sort((a, b) => fit(b) - fit(a))[0]]; }
    return sc.map((d, i) => { const third = (sc[(i + 2) % 7] - d + 12) % 12, fifth = (sc[(i + 4) % 7] - d + 12) % 12, q = third === 4 && fifth === 7 ? '' : third === 3 && fifth === 7 ? 'm' : fifth === 6 ? 'dim' : fifth === 8 ? 'aug' : third === 4 ? '' : 'm'; return { root: (key + d) % 12, q, degree: i }; });
  }
  const chordTones = c => [0, c.q === 'm' || c.q === 'dim' ? 3 : 4, c.q === 'dim' ? 6 : c.q === 'aug' ? 8 : 7].map(d => (c.root + d) % 12);
  /* tilt: 0 the most expected chords, 1 leans wistful, 2 leans open and bright */
  function suggestChords(notes, key, scale, bars, barLen, tilt = 0, rich = 0) {
    /* the best path through the whole tune: chords that hold its notes, avoid rubbing against them, and keep moving */
    const T = triads(key, scale), S = (SCALES[scale] || SCALES.major).map(q => (q + key) % 12), prior = [[0.3, 0.05, 0, 0.22, 0.24, 0.16, -0.3], [0.1, 0.24, 0.12, 0.26, 0.08, 0.36, -0.3], [0.16, 0.08, 0.1, 0.4, 0.3, 0.14, -0.3]][tilt % 3];
    const L = T.map(c => { const base = chordTones(c), all = rich ? colour(c, rich, S) : base; return Array.from({ length: 12 }, (_, p) => base.includes(p) ? 1 : all.includes(p) ? 0.75 : base.includes((p + 11) % 12) ? -0.9 : -0.35); });
    const go = (a, b) => { if (a === b) return -0.34; const A = T[a], B = T[b], up = (B.root - A.root + 12) % 12; return (up === 5 || up === 7 ? 0.08 : up === 9 || up === 8 ? 0.05 : 0) + (A.degree === 4 && B.degree === 0 ? 0.08 : 0); };
    let best = null; const from = [];
    for (let b = 0; b < bars; b++) {
      const w = new Float64Array(12); let sum = 0; for (const n of notes) { const a = Math.max(n.t, b * barLen), z = Math.min(n.t + n.d, (b + 1) * barLen); if (z > a) { const v = (z - a) * (n.t <= b * barLen + 0.15 && n.t + n.d > b * barLen ? 1.5 : 1); w[((n.midi % 12) + 12) % 12] += v; sum += v; } }
      const here = T.map((c, i) => { let s = prior[c.degree] + (c.q === 'dim' || c.q === 'aug' ? -0.4 : 0); if (sum) for (let p = 0; p < 12; p++) s += L[i][p] * w[p] / sum; return s + (b === bars - 1 && c.degree === 0 ? 0.2 : b === 0 && c.degree === 0 ? (tilt % 3 ? 0.05 : 0.25) : 0); }), back = new Array(T.length).fill(0);
      best = here.map((s, i) => { if (!best) return s; let m = -1e9; for (let k = 0; k < T.length; k++) { const v = best[k] + go(k, i); if (v > m) { m = v; back[i] = k; } } return m + s; }); from.push(back);
    }
    const out = []; let i = best ? best.indexOf(Math.max(...best)) : 0; for (let b = bars - 1; b >= 0; b--) { out[b] = { ...T[i] }; i = from[b][i]; } return out;
  }
  // rhythms for whole chords, in beats: [when, how long, softer by]
  const HITS = { stab: [[0.5, 0.3], [1.5, 0.3], [2.5, 0.3], [3.5, 0.3]], bounce: [[0, 0.7], [0.75, 0.7], [1.5, 0.45], [2, 0.7, -1], [2.75, 0.7], [3.5, 0.45]], skank: [[1, 0.3], [2.5, 0.3], [3, 0.3, -3]], lazy: [[0, 2.3], [2.5, 1.35, -3]], comp: [[0, 0.5], [1.67, 0.4, -2], [2.67, 1.1, -3]], push: [[0, 1.4], [1.5, 0.9, -2], [2.5, 1.4, -1]] };
  /* small, repeatable differences, so nothing lands exactly on the grid or at the same loudness twice */
  const loose = seed => { let s = seed * 7919 + 13; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 4; i++) r(); return () => (r() + r() + r()) / 1.5 - 1; };
  /* the seventh, and for jazzier chords the ninth, that belong to the scale */
  function colour(c, rich, scale) { const base = chordTones(c); if (!rich) return base; const has = d => !scale || scale.includes((c.root + d) % 12), m = c.q === 'm' || c.q === 'dim', sev = m ? 10 : has(11) ? 11 : 10; return rich > 1 && has(14) && c.q !== 'dim' ? [base[1], base[2], (c.root + sev) % 12, (c.root + 14) % 12] : [...base, (c.root + sev) % 12]; }
  /* chords -> lanes of notes */
  function playChords(chords, style, barLen, beats, centre = 60, o = {}) {
    const lanes = [[], [], [], []], beat = barLen / beats, feel = o.feel || 0; let last = null; if (style === 'drone') { const k = o.key || 0; chords = chords.map(() => ({ root: k, q: '', five: 1 })); }
    chords.forEach((c, b) => { if (!c) return; const t = b * barLen, base = c.five ? [c.root, (c.root + 7) % 12, c.root] : colour(c, o.rich, o.scale), v = base.map(p => { let m = centre - 6 + ((p - (centre - 6)) % 12 + 12) % 12; return m; }); if (last) v.forEach((m, i) => { const near = [m - 12, m, m + 12].filter(q => q >= centre - 9 && q <= centre + 12).reduce((a, q) => Math.min(...last.map(l => Math.abs(l - q))) < Math.min(...last.map(l => Math.abs(l - a))) ? q : a, m); v[i] = near; }); v.sort((a, z) => a - z); for (let i = 1; i < v.length; i++) while (v[i] <= v[i - 1]) v[i] += 12; last = v; const N = v.length, put = (l, at, d, vel) => lanes[l].push({ t: t + at, d, midi: v[l % N] + (l >= N ? 12 : 0), vel });
      if (style === 'hold' || style === 'drone') v.forEach((_, i) => put(i, 0, barLen * 0.98, -7));
      else if (style === 'strum') for (const [at, vel, up] of beats === 3 ? [[0, -3], [1, -9], [2, -9]] : [[0, -3], [1, -9], [1.5, -12, 1], [2.5, -11, 1], [3, -7]]) for (let i = 0; i < 4; i++) put(up ? 3 - i : i, at * beat + i * 0.014, beat * 0.95, vel - i * 0.4);
      else if (HITS[style] && beats === 4) for (const [at, d, w = 0] of HITS[style]) v.forEach((_, i) => put(i, at * beat, d * beat, w - 5));
      else if (style === 'riff') { const seq = [0, 0, 2, 3, 1, 0, 2, 1]; [0, 0.75, 1.5, 2, 2.5, 3, 3.5].filter(a => a < beats).forEach((a, i) => put(seq[(i + b * 3) % 8], a * beat, beat * 0.45, i % 3 ? -8 : -4)); }
      else if (style === 'pulse') for (let q = 0; q < beats; q++) v.forEach((_, i) => put(i, q * beat, beat * 0.9, q ? -9 : -5));
      else { const order = [0, 1, 2, 3, 2, 1], step = beat / 2; for (let q = 0; q < beats * 2; q++) put(order[q % order.length], q * step, step * 1.9, q % 2 ? -10 : -6); } });
    if (feel) lanes.forEach((l, k) => { const r = loose(k + 3), w = loose(97); for (const n of l) { const on = Math.abs(n.t / beat - Math.round(n.t / beat)) < 0.02; n.t = Math.max(0, n.t + feel * (w() * 0.007 + r() * 0.004 + (style === 'strum' ? 0 : k * 0.009))); n.vel += feel * (r() * 2.2 + (on ? 0.8 : -1.2) - k * 0.35); } });
    for (const l of lanes) { l.sort((a, z) => a.t - z.t); l.forEach((n, i) => { if (l[i + 1]) n.d = Math.min(n.d, Math.max(0.05, l[i + 1].t - n.t - 0.01)); }); } return lanes;
  }
  function playBass(chords, style, barLen, beats, o = {}) {
    const beat = barLen / beats, out = [], r2 = loose(41); chords.forEach((c, b) => { if (!c) return; const r = 33 + (((c.root - 33) % 12) + 12) % 12, five = r + (c.q === 'dim' ? 6 : 7) > 48 ? r - 5 : r + 7, next = chords[b + 1], to = next ? 33 + (((next.root - 33) % 12) + 12) % 12 : r, P = beats === 3 ? [[0, r, 2.6]] : style === 'hold' ? [[0, r, 3.8]] : style === 'offbeat' ? [[0.5, r, .42], [1.5, r, .42], [2.5, r, .42], [3.5, r + 12 > 50 ? r : r + 12, .42]] : style === 'lazy' ? [[0, r, 1.9], [2.5, r, .9], [3.5, five, .45]] : style === 'low' ? [[0, r, 3.9]] : style === 'drive' ? [0, 1, 2, 3, 4, 5, 6, 7].map(i => [i / 2, i === 7 ? five : r, .42]) : style === 'trap' ? [[0, r, 1.6], [1.75, r, .6], [2.5, r, .9], [3.5, five, .45]] : style === 'break' ? [[0, r, 1.4], [1.5, r, .4], [2.5, five, .9], [3.5, r, .45]] : style === 'walk' ? [[0, r, .95], [1, r + (c.q === 'm' || c.q === 'dim' ? 3 : 4), .95], [2, five, .95], [3, to > r ? to - 1 : to + 1, .95]] : [[0, r, 1.4], [1.5, r, .45], [2, five, 1.4], [3.5, r, .45]]; for (const [at, m, d] of P) out.push({ t: Math.max(0, b * barLen + at * beat + (o.late || 0) * 0.6 + (o.feel || 0) * r2() * 0.006), d: d * beat, midi: m, vel: (at ? -7 : -3) + (o.feel || 0) * r2() * 1.6 }); }); return [out];
  }

  /* ---------- drums, played rather than typed ----------
     o: beat (seconds), beats in a bar, swing, feel 0..1, late (seconds the backbeat sits behind), busy 0..1, fill (bars between fills, or 0) */
  const BACK = ['snare', 'clap', 'stick', 'na', 'quinto'], TOP = ['hat', 'shaker', 'ride', 'ti', 'tamb', 'open', 'rim'];
  function groove(lanes, bars, steps, o) {
    const step = bars * o.beats * o.beat / steps, per = steps / bars, times = o.fill ? Math.ceil(o.fill / bars) : 1, total = bars * times, hits = [], j = loose(11), v = loose(29), pick = loose(53), feel = o.feel || 0, busy = o.busy === undefined ? 0.5 : o.busy, q = per / o.beats;
    const add = (lane, i, vel, extra = 0) => { const off = i % 2 ? (o.swing || 0) * step : 0, late = BACK.includes(lane) ? o.late || 0 : 0, t = i * step + off + late + extra + (i ? feel * j() * 0.006 : 0); hits.push({ lane, t: Math.max(0, t), vel: clamp(vel * (1 + feel * v() * 0.16 + (o.feel ? 0 : v() * 0.05)) * (TOP.includes(lane) && feel && i % q ? 1 - feel * 0.14 : 1), 0.06, 1), wrap: 1 }); };
    for (let r = 0; r < times; r++) { const at = r * steps, lastBar = o.fill && r === times - 1, cut = lastBar ? steps - Math.max(q, Math.round(per / 4)) : steps;
      for (const [lane, l] of Object.entries(lanes)) l.forEach((x, i) => {
        const p = (pick() + 1) / 2; if (i >= cut && !TOP.includes(lane)) return; if (x) { if (busy < 0.5 && x < 0.5 && p > busy * 2) return; if (busy < 0.25 && i % q && x < 0.75) return; add(lane, at + i, x); }
        else if (busy > 0.5 && p < (busy - 0.5) * 1.5) { if (['hat', 'shaker', 'ti'].includes(lane)) add(lane, at + i, 0.3); else if (BACK.includes(lane) && i % q && p < (busy - 0.5) * 0.5) add(lane, at + i, 0.18); }
      });
      if (lastBar) { const has = Object.keys(lanes), sn = BACK.find(b => has.includes(b)) || 'snare', n = steps - cut, F = has.includes('na') ? [['na', 0], ['na', 0.25], ['ti', 0.5], ['dha', 0.75]] : [[sn, 0], [sn, 0.25], ['tom', 0.5], [sn, 0.75]]; if (n >= 4) for (const [l, u] of F) add(l, at + cut + Math.round(u * n), 0.62 + u * 0.3); else for (let i = 0; i < n; i++) add(i === n - 1 ? sn : 'tom', at + cut + i, 0.7 + 0.1 * i); }
    }
    return { hits, bars: total };
  }

  /* ---------- loudness ---------- */
  /* how loud people hear it (ITU-R BS.1770, the scale streaming services use) */
  function lufs(chs, sr) {
    const pre = (() => { const f = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196, K = Math.tan(Math.PI * f / sr), Vh = 10 ** (G / 20), Vb = Vh ** 0.4996667741545416, a0 = 1 + K / Q + K * K; return [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]; })(), rlb = (() => { const f = 38.13547087602444, Q = 0.5003270373238773, K = Math.tan(Math.PI * f / sr), a0 = 1 + K / Q + K * K; return [1, -2, 1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]; })();
    const H = Math.round(sr * 0.1), n = Math.floor(chs[0].length / H); if (n < 4) return -70; const e = new Float64Array(n);
    for (const x of chs) { let a1 = 0, a2 = 0, b1 = 0, b2 = 0, c1 = 0, c2 = 0; for (let k = 0; k < n; k++) { let s = 0; for (let i = k * H, z = i + H; i < z; i++) { const v = x[i], y = pre[0] * v + pre[1] * a1 + pre[2] * a2 - pre[3] * b1 - pre[4] * b2; a2 = a1; a1 = v; const w = y - 2 * b1 + b2 - rlb[3] * c1 - rlb[4] * c2; b2 = b1; b1 = y; c2 = c1; c1 = w; s += w * w; } e[k] += s / H; } }
    if (chs.length === 1) for (let k = 0; k < n; k++) e[k] *= 2; const B = []; for (let k = 0; k + 4 <= n; k++) B.push((e[k] + e[k + 1] + e[k + 2] + e[k + 3]) / 4); const L = v => -0.691 + 10 * Math.log10(v + 1e-12), mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1), g1 = B.filter(v => L(v) > -70); if (!g1.length) return -70; const gate = L(mean(g1)) - 10, g2 = g1.filter(v => L(v) > gate); return L(mean(g2.length ? g2 : g1));
  }
  /* the last step of a finished song: bring it to the wanted loudness and catch the peaks before they clip, looking 4 ms ahead */
  function finish(chs, sr, target = -14, ceiling = -1) {
    const n = chs[0].length, top = db2a(ceiling), look = Math.round(sr * 0.004), rel = Math.exp(-1 / (sr * 0.09)), need = new Float32Array(n), peak = g => { for (let i = 0; i < n; i++) { let p = 0; for (const x of chs) { const a = Math.abs(x[i]), b = i + 1 < n ? Math.abs((x[i] + x[i + 1]) * 0.5625 - ((i ? x[i - 1] : 0) + (x[i + 2] || 0)) * 0.0625) : 0; if (a > p) p = a; if (b > p) p = b; } p *= g; need[i] = p > top ? top / p : 1; } };
    let now = lufs(chs, sr), gain = db2a(clamp(target - now, -30, 24)), out = chs;
    for (let pass = 0; pass < 2; pass++) {
      peak(gain); const dq = new Int32Array(n); let h = 0, t = 0, g = 1; out = chs.map(() => new Float32Array(n)); const lo = new Float32Array(n);
      for (let i = 0; i < n; i++) { while (t > h && need[dq[t - 1]] >= need[i]) t--; dq[t++] = i; while (dq[h] < i - look) h++; lo[i] = need[dq[h]]; }     // the lowest gain needed in the last few milliseconds
      let s = 0; for (let i = 0; i < Math.min(look, n); i++) s += 1; for (let i = 0; i < n; i++) { g = lo[i] < g ? lo[i] : 1 - (1 - g) * rel > lo[i] ? lo[i] : 1 - (1 - g) * rel; lo[i] = g; }
      for (let i = 0; i < n; i++) { s += lo[i] - (i >= look ? lo[i - look] : 1); const k = s / look; if (i >= look) chs.forEach((x, c) => { out[c][i - look] = x[i - look] * gain * k; }); } for (let i = Math.max(0, n - look); i < n; i++) chs.forEach((x, c) => { out[c][i] = x[i] * gain * lo[n - 1]; });
      const got = lufs(out, sr); if (Math.abs(target - got) < 0.4 || pass) break; gain *= db2a(clamp(target - got, -3, 3));
    }
    for (const x of out) for (let i = 0; i < n; i++) if (x[i] > top) x[i] = top; else if (x[i] < -top) x[i] = -top; return out;
  }

  /* ---------- files ---------- */
  function wav(ch, sr, bits = 16) { if (bits === 24) return wav24(ch, sr); const n = ch[0].length, c = ch.length, b = new ArrayBuffer(44 + n * c * 2), v = new DataView(b), s = (p, t) => { for (let i = 0; i < t.length; i++) v.setUint8(p + i, t.charCodeAt(i)); }; s(0, 'RIFF'); v.setUint32(4, 36 + n * c * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, c, true); v.setUint32(24, sr, true); v.setUint32(28, sr * c * 2, true); v.setUint16(32, c * 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * c * 2, true); let p = 44; for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) { // a whisper of noise below the last bit, so quiet endings fade smoothly instead of crackling
      v.setInt16(p, clamp(Math.round(ch[k][i] * 32767 + Math.random() - Math.random()), -32768, 32767), true); p += 2; } return b; }
  function wav24(ch, sr) {
    const n = ch[0].length, c = ch.length, u = new Uint8Array(44 + n * c * 3), v = new DataView(u.buffer), s = (p, t) => { for (let i = 0; i < t.length; i++) u[p + i] = t.charCodeAt(i); }; s(0, 'RIFF'); v.setUint32(4, 36 + n * c * 3, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, c, true); v.setUint32(24, sr, true); v.setUint32(28, sr * c * 3, true); v.setUint16(32, c * 3, true); v.setUint16(34, 24, true); s(36, 'data'); v.setUint32(40, n * c * 3, true);
    let p = 44; for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) { const q = clamp(Math.round(ch[k][i] * 8388607), -8388608, 8388607); u[p++] = q; u[p++] = q >> 8; u[p++] = q >> 16; } return u.buffer;
  }
  /* tracks: [{name, program, drum, notes:[{t, d, midi, vel(0..1)}]}] */
  function midi(tracks, bpm, beats) {
    const Q = 480, vl = v => { const o = [v & 127]; while (v >>= 7) o.unshift(v & 127 | 128); return o; }, str = s => [...new TextEncoder().encode(s)], chunk = (id, d) => [...str(id), d.length >>> 24, d.length >>> 16 & 255, d.length >>> 8 & 255, d.length & 255, ...d], tempo = Math.round(6e7 / bpm);
    const out = [chunk('MTrk', [0, 255, 81, 3, tempo >> 16, tempo >> 8 & 255, tempo & 255, 0, 255, 88, 4, beats, 2, 24, 8, 0, 255, 47, 0])]; let ch = 0;
    for (const t of tracks) { const c = t.drum ? 9 : ch === 9 ? (ch = 10) : ch; if (!t.drum) ch = (ch + 1) % 16; const nm = str(t.name).slice(0, 100), ev = []; for (const n of t.notes) { const a = Math.max(0, Math.round(n.t * bpm / 60 * Q)), z = Math.max(a + 10, Math.round((n.t + n.d) * bpm / 60 * Q)), k = clamp(Math.round(n.midi), 0, 127); ev.push([a, 144 | c, k, clamp(Math.round((n.vel || 0.7) * 127), 1, 127)], [z, 128 | c, k, 0]); } ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const d = [0, 255, 3, nm.length, ...nm]; if (!t.drum) d.push(0, 192 | c, t.program || 0); let last = 0; for (const e of ev) { d.push(...vl(e[0] - last), e[1], e[2], e[3]); last = e[0]; } d.push(0, 255, 47, 0); out.push(chunk('MTrk', d)); }
    return new Uint8Array([...chunk('MThd', [0, 1, out.length >> 8, out.length & 255, Q >> 8, Q & 255]), ...out.flat()]);
  }
  /* .hum files: header, then raw data that is only looked at, never copied */
  function open(buf) {
    const u = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf, len = new DataView(u.buffer, u.byteOffset, 4).getUint32(0, true), m = JSON.parse(new TextDecoder().decode(u.subarray(4, 4 + len))), base = u.byteOffset + 4 + len, U = (o, l) => new Uint8Array(u.buffer, base + o, l), S = (o, l) => new Int8Array(u.buffer, base + o, l);
    if (m.notes) m.notes = m.notes.map(n => ({ ...n, H: U(n.o, n.n * n.nh), B: U(n.b, n.n * NB), c: S(n.c, n.n), a: S(n.a, n.n) })); const raw = s => ({ midi: s.midi, dyn: s.dyn, bytes: U(s.o, s.l) }); if (m.samples) m.samples = m.samples.map(raw); if (m.lanes) m.lanes = m.lanes.map(l => ({ ...l, hits: l.hits.map(raw) })); return m;
  }
  /* a decoded recording, trimmed to its strike and levelled; kept as 16-bit to halve the memory */
  function sample(x, sr, s) { let pk = 1e-6; for (const v of x) if (Math.abs(v) > pk) pk = Math.abs(v); let i = 0; while (i < x.length && Math.abs(x[i]) < pk * 0.02) i++; i = Math.max(0, i - Math.round(sr * 0.002)); const n = x.length - i, d = new Int16Array(n), k = 32767 / pk; let e = 0; const w = Math.min(n, Math.round(sr * 0.5)); for (let j = 0; j < n; j++) { const v = x[i + j]; d[j] = v * k; if (j < w) e += v * v; } s.data = d; s.sr = sr; s.gain = 0.13 / (Math.sqrt(e / w) + 1e-6) / k; return s; }
  function hit(x, sr, s) { let pk = 1e-6; for (const v of x) if (Math.abs(v) > pk) pk = Math.abs(v); const d = new Int16Array(x.length), k = 32767 / pk; for (let j = 0; j < x.length; j++) d[j] = x[j] * k; s.data = d; s.sr = sr; s.gain = 0.9 / 32767; return s; }
  const notesFrom = perf => perf.phrases.flatMap(p => p.notes.map(e => ({ t: p.t + e.a / FPS, d: (e.b - e.a) / FPS, midi: Math.round(e.midi), vel: clamp(0.85 + e.rel / 40, 0.2, 1) })));

  return { SR, FPS, NB, SCALES, readNotes, vary, cleanVoice, polishVoice, stepBy, snapTo, db2a, rate, pump, groove, lufs, finish, colour, findTempo, attacks, openness, follow, along, FEEL, trackPitch, phrases, notesOf, tuningOffset, guessKey, keyOfNotes, fitKey, shape, plan, render, renderNotes, renderVoice, renderHits, beatbox, triads, chordTones, suggestChords, playChords, playBass, notesFrom, analyseNote, learnNotes, learn, roomIR, level, wav, midi, open, sample, hit, hz, midiOf, resample, smooth, pct };
});
