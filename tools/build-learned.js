/* Builds the instruments that come from solo stretches of openly licensed recordings.
   Usage: node tools/build-learned.js <folder with the recordings named below> [ids...]      Needs ffmpeg. */
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process'), M = require('../engine.js'), { findPlucks, finishPluck } = require('./plucks.js');
const DIR = process.argv[2], only = process.argv.slice(3), OUT = path.join(__dirname, '../instruments'), SR = 44100;
const read = p => { const b = execFileSync('ffmpeg', ['-v', 'fatal', '-i', p, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 }); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const cut = (x, seg) => { const ps = seg.map(([a, b]) => x.subarray(a * SR, Math.min(x.length, b * SR))), y = new Float32Array(ps.reduce((s, p) => s + p.length, 0)); let k = 0; for (const p of ps) { y.set(p, k); k += p.length; } return y; };
const REC = {
  // seconds that hold the instrument on its own; from/to = notes it can be trusted for
  nadaswaram: { meta: { name: 'Nadaswaram', group: 'Indian', range: [55, 81], centre: 69, vibrato: 0.3, noise: 0.6 }, eq: [[3000, 0], [3500, 9], [4000, 18], [6000, 18], [7500, 13], [12000, 10]],
    parts: [{ file: 'n313.mp3', seg: [[0, 330], [1455, 1480]], o: { fmin: 180, fmax: 1300, lo: 55, hi: 84 } }] },      // archive.org/details/dni.ncaa.IGNCA-KNC_4_1_91_ATS_313-SP, side A left
  sarangi: { meta: { name: 'Sarangi', group: 'Indian', range: [55, 83], centre: 67, vibrato: 0.3, noise: 0.7 },
    parts: [{ file: 'sar_dat.mp3', seg: [[50, 165], [222, 262]], o: { fmin: 180, fmax: 1400, lo: 56, hi: 84 } }] },     // archive.org/details/dni.ncaa.IGRMS-DA_18-DAT
  bansuri: { meta: { name: 'Bansuri', group: 'Indian', range: [59, 93], centre: 74, vibrato: 0.25, noise: 0.7 },
    parts: [{ file: 'bans_e.ogg', seg: [[0, 99]], o: { fmin: 240, fmax: 1200, lo: 60, hi: 84, top: 9800 }, to: 75.6 }, { file: 'bans_s2.ogg', seg: [[0, 54]], o: { fmin: 380, fmax: 2100, lo: 68, hi: 96, top: 9800 }, from: 75.6 }] } // commons: Bansuri_sample_E_bass.ogg, Sample2.ogg
};
const VEENA = { meta: { id: 'veena', name: 'Veena', group: 'Indian', kind: 'pluck', range: [39, 71], centre: 56, release: 0.35, hang: 1.6 }, file: 'kir.mp3', at: [438.1, 69.5, 475.2, 275.6, 432.0, 34.0, 107.3, 118.4, 193.0, 319.0, 370.8, 363.3] }; // archive.org/details/LR_kIravANI
function sustained(id, segs) {
  const r = REC[id]; let notes = [];
  for (const p of r.parts) { const q = M.learnNotes(cut(read(path.join(DIR, p.file)), segs ? segs(p) : p.seg), SR, p.o); if (q.error) throw Error(id + ' ' + q.error); notes.push(...q.notes.filter(n => (!p.from || n.midi >= p.from) && (!p.to || n.midi < p.to))); }
  notes = notes.filter(n => n.n >= 44 || !notes.some(m => m !== n && m.n >= 44 && m.dyn === n.dyn && Math.abs(m.midi - n.midi) <= 3.2));
  if (r.eq) for (const n of notes) for (let k = 0; k < n.nh; k++) { const f = (k + 1) * M.hz(n.midi); let g = f <= r.eq[0][0] ? 0 : r.eq[r.eq.length - 1][1]; for (let i = 1; i < r.eq.length; i++) if (f > r.eq[i - 1][0] && f <= r.eq[i][0]) g = r.eq[i - 1][1] + (r.eq[i][1] - r.eq[i - 1][1]) * (f - r.eq[i - 1][0]) / (r.eq[i][0] - r.eq[i - 1][0]); if (g) for (let i = 0; i < n.n; i++) { const j = i * n.nh + k; if (n.H[j]) n.H[j] = Math.min(255, Math.round(n.H[j] + g * 2.5)); } }
  return { id, kind: 'sustain', phase: r.phase || [], ...r.meta, notes: notes.sort((a, b) => a.midi - b.midi || a.dyn - b.dyn) };
}
module.exports = { sustained, REC, read, cut };
if (require.main === module) {
  for (const id of Object.keys(REC)) { if (only.length && !only.includes(id)) continue; const m = sustained(id); fs.writeFileSync(path.join(OUT, id + '.js'), `Musix.add(${JSON.stringify(M.pack(m))});\n`); console.log(id, m.notes.length, 'tones', m.notes.map(n => n.midi.toFixed(0) + (n.dyn > 0.5 ? 'L' : 's')).join(' '), Math.round(fs.statSync(path.join(OUT, id + '.js')).size / 1024) + ' KB'); }
  if (!only.length || only.includes('veena')) {
    const x = read(path.join(DIR, VEENA.file)), all = findPlucks(x, { spread: 0.6, rise: 6, min: 0.32 }).plucks, m = { ...VEENA.meta, samples: [] };
    for (const at of VEENA.at) { const p = all.reduce((a, b) => Math.abs(b.s / 200 - at) < Math.abs(a.s / 200 - at) ? b : a), y = finishPluck(x, p); let pk = 0; for (const v of y) pk = Math.max(pk, Math.abs(v)); fs.writeFileSync('/tmp/p.wav', Buffer.from(M.wav([y.map(v => v / pk * 0.8)], SR))); execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', '/tmp/p.wav', '-b:a', '80k', '/tmp/p.mp3']); m.samples.push({ midi: +p.midi.toFixed(3), dyn: 0.8, mp3: fs.readFileSync('/tmp/p.mp3').toString('base64') }); }
    m.samples.sort((a, b) => a.midi - b.midi); fs.writeFileSync(path.join(OUT, 'veena.js'), `Musix.add(${JSON.stringify(m)});\n`); console.log('veena', m.samples.length, 'plucks', m.samples.map(s => s.midi.toFixed(1)).join(' '), Math.round(fs.statSync(path.join(OUT, 'veena.js')).size / 1024) + ' KB');
  }
}
