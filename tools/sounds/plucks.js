/* Finds clean single plucks in a solo recording of a plucked instrument and turns them into playable notes.
   A pluck is kept if its pitch holds still, nothing else is ringing over it, and the next pluck is far enough away.
   Its tail is then carried on with the fading partials measured in the note itself, so long hums do not run dry. */
const M = require('../../public/engine/engine.js'), SR = M.SR, TAU = Math.PI * 2;
function findPlucks(x, o = {}) {
  const t = M.trackPitch(x, SR, { fmin: o.fmin || 60, fmax: o.fmax || 900 }), H = SR / 200, n = t.n - 1, e = new Float32Array(n), all = new Float32Array(n), a = Math.exp(-TAU * 1500 / SR); let p = 0, q = 0;
  for (let i = 0; i < n; i++) { let s = 0, w = 0; for (let j = Math.round(i * H), J = Math.round((i + 1) * H); j < J; j++) { const v = x[j] || 0; q = a * (q + v - p); p = v; s += q * q; w += v * v; } e[i] = 10 * Math.log10(s / H + 1e-10); all[i] = 10 * Math.log10(w / H + 1e-10); }
  const on = []; for (let i = 8; i < n - 8; i++) { const before = (e[i - 3] + e[i - 4] + e[i - 5] + e[i - 6]) / 4, after = Math.max(e[i], e[i + 1], e[i + 2]); if (after - before > 7 && after > M.pct(e, 0.5) && (!on.length || i - on[on.length - 1] > 10)) { let b = i; while (b > i - 4 && e[b - 1] > before + 2) b--; on.push(b); } }
  const out = [];
  for (let k = 0; k < on.length - 1; k++) {
    const s = on[k], len = on[k + 1] - s; if (len < (o.min || 0.5) * 200) continue; const m = [], c = []; for (let i = s + 10; i < s + Math.min(len - 6, 110); i++) if (!Number.isNaN(t.midi[i])) { m.push(t.midi[i]); c.push(t.conf[i]); }
    if (m.length < 0.88 * (Math.min(len - 6, 110) - 10)) continue; const med = M.pct(m, 0.5), spread = M.pct(m, 0.92) - M.pct(m, 0.08); if (spread > (o.spread || 0.3)) continue;
    let pre = 0; for (let i = s - 12; i < s - 3; i++) pre += all[i] / 9; let pk = -200; for (let i = s; i < s + 20; i++) pk = Math.max(pk, all[i]); if (pk - pre < (o.rise || 8)) continue;
    out.push({ s, len, midi: med, conf: M.pct(c, 0.5), rise: pk - pre, pk, score: Math.min(len, 320) / 320 + 3 * (M.pct(c, 0.5) - 0.85) + Math.min(pk - pre, 26) / 26 - spread });
  } return { plucks: out, onsets: on.length, track: t };
}
function proj(x, c, L, f) { let r = 0, q = 0, w = 0; const s = Math.round(c - L / 2), d = TAU * f / SR; for (let i = 0; i < L; i++) { const h = 0.5 - 0.5 * Math.cos(TAU * i / L), v = (x[s + i] || 0) * h; r += v * Math.cos(d * (s + i - c)); q -= v * Math.sin(d * (s + i - c)); w += h; } return [2 * r / w, 2 * q / w]; }
function finishPluck(x, p, secs = 4) {
  // stop before any softer second pluck: the upper partials may only fall
  const a = Math.max(0, p.s * SR / 200 - 0.012 * SR | 0), h5 = Math.round(SR * 0.005), hp = Math.exp(-TAU * 3800 / SR), en = []; let u1 = 0, u2 = 0, u3 = 0, u4 = 0, T = p.len / 200;
  for (let i = 0; i < T * 200; i++) { let e = 0; for (let j = 0; j < h5; j++) { const v = x[a + i * h5 + j] || 0; u2 = hp * (u2 + v - u1); u1 = v; u4 = hp * (u4 + u2 - u3); u3 = u2; e += u4 * u4; } en.push(e); }
  const sm = en.map((_, i) => 10 * Math.log10((en[i] + (en[i + 1] || en[i]) + (en[i - 1] || en[i]) + (en[i + 2] || en[i])) / 4 + 1e-12)); for (let i = 30; i < sm.length - 4; i++) { const was = Math.min(sm[i - 8], sm[i - 7], sm[i - 6]); if (sm[i] > was + 3.5 && sm[i] > Math.max(...sm.slice(0, 20)) - 36) { T = Math.max(0.24, i * 0.005 - 0.03); break; } }
  const end = Math.min(T - 0.045, 1.7), n = Math.round(secs * SR), y = new Float32Array(n), f0 = M.hz(p.midi), nh = Math.min(48, Math.floor(9000 / f0)), L = Math.round(Math.max(0.05, 6 / f0) * SR), t0 = 0.08, tc = end - 0.06;
  for (let i = 0; i < n && i < (end + 0.03) * SR; i++) y[i] = x[a + i] || 0;
  const tail = new Float32Array(n), base = a + 0.012 * SR;
  for (let k = 1; k <= nh; k++) {
    // true frequency of this partial, then its fade
    const ts = [], db = []; let f = k * f0; const p1 = proj(x, base + (tc - 0.06) * SR, L, f), p2 = proj(x, base + (tc - 0.04) * SR, L, f); let dph = Math.atan2(p2[1], p2[0]) - Math.atan2(p1[1], p1[0]) - TAU * f * 0.02; dph -= TAU * Math.round(dph / TAU); f += Math.max(-f * 0.006, Math.min(f * 0.006, dph / (TAU * 0.02)));
    for (let u = t0; u < tc; u += Math.min(0.03, (tc - t0) / 6)) { const z = proj(x, base + u * SR, L, f); ts.push(u); db.push(20 * Math.log10(Math.hypot(z[0], z[1]) + 1e-7)); } const mt = ts.reduce((s, v) => s + v, 0) / ts.length, md = db.reduce((s, v) => s + v, 0) / db.length; let sxy = 0, sxx = 0; ts.forEach((u, i) => { sxy += (u - mt) * (db[i] - md); sxx += (u - mt) ** 2; });
    const slope = Math.max(-60, Math.min(-11 - 0.8 * k, sxx ? sxy / sxx : -20)), z = proj(x, base + tc * SR, L, f), A = Math.hypot(z[0], z[1]), ph = Math.atan2(z[1], z[0]); if (A < 1e-6) continue;
    const c0 = Math.round((0.012 + tc) * SR), g = Math.pow(10, slope / 20 / SR), w = TAU * f / SR; let amp = A * Math.pow(g, -0.05 * SR); for (let i = c0 - Math.round(0.05 * SR); i < n; i++) { if (i >= 0) tail[i] += amp * Math.cos(w * (i - c0) + ph); amp *= g; }
  }
  const x0 = Math.round((0.012 + tc - 0.045) * SR), xl = Math.round(0.09 * SR); for (let i = 0; i < n; i++) { const u = Math.max(0, Math.min(1, (i - x0) / xl)); y[i] = y[i] * Math.cos(u * Math.PI / 2) + tail[i] * Math.sin(u * Math.PI / 2); if (i > n - SR * 0.5) y[i] *= (n - i) / (SR * 0.5); }
  return y;
}
module.exports = { findPlucks, finishPluck };
