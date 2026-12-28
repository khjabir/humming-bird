/* Rebuilds instruments/*.js from the original open recordings.
   Usage: node tools/build-instruments.js <folder with the downloaded sample sets> [instrument ids...]
   Needs ffmpeg. Sources and licences are listed in SOURCES.md. */
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const M = require('../engine.js'), SRC = process.argv[2], only = process.argv.slice(3), OUT = path.join(__dirname, '../instruments');
const NN = { C: 0, 'C#': 1, DB: 1, D: 2, 'D#': 3, EB: 3, E: 4, F: 5, 'F#': 6, GB: 6, G: 7, 'G#': 8, AB: 8, A: 9, 'A#': 10, BB: 10, B: 11 };
const num = (n, o) => NN[n.toUpperCase()] + 12 * (+o + 1);
const read = (p, sr = 44100, a = []) => { const b = execFileSync('ffmpeg', ['-v', 'error', '-i', p, ...a, '-ac', '1', '-ar', String(sr), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 }); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const ls = d => fs.readdirSync(path.join(SRC, d)).filter(f => /\.(wav|flac)$/i.test(f)).map(f => ({ f, p: path.join(SRC, d, f) }));
const DYN = { pp: 0.2, p: 0.3, mf: 0.6, f: 0.8, ff: 1 };
const sol = (d, lo, hi, step = 3) => () => { const all = ls('tinysol/' + d + '/ordinario').map(x => { const m = x.f.match(/-ord-([A-G]#?)(\d)-(pp|mf|ff)-(\w+)-/); return m && { ...x, midi: num(m[1], m[2]), dyn: DYN[m[3]], str: m[4] }; }).filter(Boolean), out = []; for (let k = lo; k <= hi; k += step) for (const dy of [0.2, 0.6, 1]) { const c = all.filter(x => x.dyn === dy && Math.abs(x.midi - k) <= 1).sort((a, b) => Math.abs(a.midi - k) - Math.abs(b.midi - k) || a.str.localeCompare(b.str)); if (c[0]) out.push(c[0]); } return out; };
const GM = 'gm/Discord GM/Melodic/', V = 'VCSL/';
const I = [
  { id: 'sitar', name: 'Sitar', group: 'Indian', kind: 'pluck', range: [48, 79], centre: 60, release: 0.3, hang: 1.6, list: () => ls(GM + '105-Sitar').filter(x => /^Str/.test(x.f)).map(x => ({ ...x, midi: [36, 38, 40, 41, 43, 45, 47][(x.f.match(/\d+/)[0] - 1) % 7] + 12 * Math.floor((x.f.match(/\d+/)[0] - 1) / 7), dyn: 0.8 })).filter(x => x.midi >= 45), secs: 4.5 },
  { id: 'shehnai', name: 'Shehnai', group: 'Indian', kind: 'sustain', range: [60, 82], centre: 70, vibrato: 0.3, list: () => ls(GM + '112-Shanai').map(x => ({ ...x, n: +x.f.match(/\d+/)[0], dyn: 0.8 })).filter(x => SHN[x.n]).map(x => ({ ...x, midi: SHN[x.n] })) },
  { id: 'harmonium', name: 'Harmonium', group: 'Indian', kind: 'sustain', bend: false, range: [48, 74], centre: 60, vibrato: 0, release: 0.12, list: () => ls('harm/euterpea harmonium/Samples').map(x => { const m = x.f.match(/Harmonium_([A-G]#?)(\d)/); return m && { ...x, midi: num(m[1], +m[2] + 1), dyn: 0.8 }; }).filter(x => x && x.midi % 3 === 0 && x.midi >= 45) },
  { id: 'violin', noise: 0.45, name: 'Violin', group: 'Strings', kind: 'sustain', range: [55, 91], centre: 70, vibrato: 0.3, list: sol('Strings/Violin', 55, 91) },
  { id: 'cello', noise: 0.5, name: 'Cello', group: 'Strings', kind: 'sustain', range: [36, 72], centre: 53, vibrato: 0.28, list: sol('Strings/Violoncello', 36, 72) },
  { id: 'erhu', noise: 0.6, name: 'Erhu', group: 'Strings', kind: 'sustain', range: [62, 84], centre: 70, vibrato: 0.35, list: () => ls('erhuc0/Samples/sus').map(x => { const m = x.f.match(/erhu_([a-g]b?)(\d)_sus_rr(\d)/); return { ...x, midi: num(m[1], +m[2] - 1), rr: m[3], dyn: 0.8 }; }).filter(x => x.rr === '1' && x.midi % 2 === 0) },
  { id: 'guitar', name: 'Acoustic guitar', group: 'Strings', kind: 'pluck', range: [40, 80], centre: 57, release: 0.25, hang: 1.2, list: () => ls(GM + '026-Acoustic Guitar (steel)').map(x => ({ ...x, midi: +x.f.match(/_(\d+)_/)[1], dyn: 0.8 })), secs: 4 },
  { id: 'harp', name: 'Harp', group: 'Strings', kind: 'pluck', bend: false, ring: true, range: [36, 91], centre: 65, release: 0.5, list: () => ls(V + 'Chordophones/Composite Chordophones/Concert Harp').map(x => { const m = x.f.match(/_([A-G])(\d)_(mf|f|p|mp)\d/); return { ...x, midi: num(m[1], m[2]), dyn: 0.8, k: m[3] }; }).filter(x => x.k === 'mf' && x.midi > 34), secs: 3.6 },
  { id: 'zither', name: 'Zither (đàn tranh)', group: 'Strings', kind: 'pluck', range: [39, 74], centre: 57, release: 0.35, hang: 1.4, list: () => ls(V + 'Chordophones/Zithers/Dan Tranh/Normal').map(x => { const m = x.f.match(/^([A-G]#?)(\d)_(\w+)_/); return m && { ...x, midi: num(m[1], m[2]), dyn: 0.8, k: m[3] }; }).filter(x => x && x.k === 'f'), secs: 4 },
  { id: 'flute', name: 'Flute', group: 'Wind', kind: 'sustain', range: [60, 93], centre: 74, vibrato: 0.2, list: sol('Winds/Flute', 60, 93) },
  { id: 'recorder', name: 'Wooden flute (recorder)', group: 'Wind', kind: 'sustain', range: [60, 84], centre: 71, vibrato: 0.2, list: () => ls(V + 'Aerophones/Edge-blown Aerophones/Baroque Tenor Recorder/Sustain').map(x => { const m = x.f.match(/Sus_([A-G]#?)(\d)/); return { ...x, midi: num(m[1], +m[2] + 1), dyn: 0.8 }; }) },
  { id: 'clarinet', name: 'Clarinet', group: 'Wind', kind: 'sustain', range: [50, 88], centre: 66, vibrato: 0.1, list: sol('Winds/Clarinet_Bb', 50, 88) },
  { id: 'oboe', name: 'Oboe', group: 'Wind', kind: 'sustain', range: [58, 89], centre: 71, vibrato: 0.2, list: sol('Winds/Oboe', 58, 89) },
  { id: 'saxophone', name: 'Alto saxophone', group: 'Wind', kind: 'sustain', range: [49, 81], centre: 63, vibrato: 0.24, list: sol('Winds/Sax_Alto', 49, 81) },
  { id: 'trumpet', noise: 0.6, name: 'Trumpet', group: 'Wind', kind: 'sustain', range: [54, 84], centre: 67, vibrato: 0.15, list: sol('Brass/Trumpet_C', 54, 84) },
  { id: 'trombone', name: 'Trombone', group: 'Wind', kind: 'sustain', range: [36, 71], centre: 53, vibrato: 0.15, list: sol('Brass/Trombone', 36, 71) },
  { id: 'piano', name: 'Piano', group: 'Keys', kind: 'pluck', bend: false, range: [36, 96], centre: 64, release: 0.3, hang: 0.8, list: () => ls(V + 'Chordophones/Zithers/Grand Piano, Steinway B/Sus').map(x => { const m = x.f.match(/_([A-G]#?)(\d)_vl(\d)/); return { ...x, midi: num(m[1], m[2]), dyn: m[3] === '2' ? 0.4 : 0.9 }; }).filter(x => x.midi >= 36 && x.midi <= 96), secs: 3 },
  { id: 'accordion', name: 'Accordion', group: 'Keys', kind: 'sustain', bend: false, range: [48, 86], centre: 65, vibrato: 0, release: 0.1, list: sol('Keyboards/Accordion', 48, 86) },
  { id: 'marimba', name: 'Marimba', group: 'Keys', kind: 'pluck', bend: false, ring: true, range: [41, 91], centre: 64, release: 0.4, list: () => ls(V + 'Idiophones/Struck Idiophones/Marimba').map(x => { const m = x.f.match(/_([A-G]#?)(\d)_(soft|med|loud)/); return { ...x, midi: num(m[1], +m[2] + 1), dyn: { soft: 0.3, med: 0.7, loud: 1 }[m[3]] }; }), secs: 1.8 },
  { id: 'vibraphone', name: 'Vibraphone', group: 'Keys', kind: 'pluck', bend: false, ring: true, range: [53, 89], centre: 70, release: 0.5, list: () => ls(V + 'Idiophones/Struck Idiophones/Vibraphone/Soft Mallets').map(x => { const m = x.f.match(/_([A-G]#?)(\d)_v(\d)/); return { ...x, midi: num(m[1], +m[2] + 1), dyn: m[3] === '1' ? 0.4 : 0.9 }; }), secs: 3.5 },
  { id: 'kalimba', name: 'Kalimba', group: 'Keys', kind: 'pluck', bend: false, ring: true, range: [47, 83], centre: 66, release: 0.4, list: () => ls(V + 'Idiophones/Plucked Idiophones/Kalimba, Kenya').map(x => { const m = x.f.match(/_([A-G]#?)(\d)_k/); return { ...x, midi: num(m[1], +m[2] + 1), dyn: 0.8 }; }), secs: 2.2 }
];
const SHN = JSON.parse(process.env.SHN || '{"9":62,"12":67,"15":72,"17":76,"19":79,"22":84}');
fs.mkdirSync(OUT, { recursive: true });
for (const d of I) {
  if (only.length && !only.includes(d.id)) continue; const { list, secs, ...meta } = d, files = list(); let size = 0, warn = [];
  if (d.kind === 'sustain') {
    meta.notes = []; for (const x of files) { const s = read(x.p); let m = x.midi, n = M.analyseNote(s, 44100, m, x.dyn); if (!n) for (const o of [12, -12, 24, -24]) { n = M.analyseNote(s, 44100, m + o, x.dyn); if (n) break; } if (!n) { warn.push('skip ' + x.f); continue; } if (Math.abs(n.midi - x.midi) > 0.6) warn.push(`${x.f} named ${x.midi} measured ${n.midi}`); meta.notes.push(n); }
    const mid = meta.notes.filter(n => n.dyn >= 0.6).sort((a, b) => Math.abs(a.midi - d.centre) - Math.abs(b.midi - d.centre))[0]; meta.phase = mid.phase; fs.writeFileSync(path.join(OUT, d.id + '.js'), `Musix.add(${JSON.stringify(M.pack(meta))});\n`);
  } else {
    meta.samples = []; for (const x of files) {
      const s = read(x.p), a = Math.max(0, s.findIndex(v => Math.abs(v) > 0.01)), cut = s.subarray(a + 2205, a + 2205 + 44100 * 0.9); let best = null;
      const f = M.hz(x.midi); for (const o of [0, 12, -12]) { const q = Math.pow(2, o / 12) * f, t = M.trackPitch(cut, 44100, { fmin: q * 0.93, fmax: q * 1.07, window: Math.max(0.05, 4 / q) }), v = []; for (let i = 4; i < t.n - 10; i++) if (!Number.isNaN(t.midi[i])) v.push(t.midi[i]); const c = v.length / t.n + (o ? 0 : 0.5); if (v.length && (!best || c > best.c)) best = { c, m: M.pct(v, 0.5) }; }
      if (!best) { warn.push('skip ' + x.f); continue; } if (Math.abs(best.m - x.midi) > 0.5) warn.push(`${x.f} named ${x.midi} measured ${best.m.toFixed(2)}`);
      const tmp = '/tmp/mx.mp3', st = Math.max(0, a / 44100 - 0.01), fade = secs - 0.6; execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', st.toFixed(3), '-t', String(secs), '-i', x.p, '-af', `afade=t=out:st=${fade}:d=0.6,loudnorm=I=-20:TP=-2:linear=true`, '-ac', '1', '-ar', '44100', '-b:a', '80k', tmp]);
      const b = fs.readFileSync(tmp); meta.samples.push({ midi: +best.m.toFixed(3), dyn: x.dyn, mp3: b.toString('base64') });
    } meta.samples.sort((a, b) => a.midi - b.midi); fs.writeFileSync(path.join(OUT, d.id + '.js'), `Musix.add(${JSON.stringify(meta)});\n`);
  }
  size = fs.statSync(path.join(OUT, d.id + '.js')).size; console.log(d.id.padEnd(11), String((meta.notes || meta.samples).length).padStart(3), 'recordings', (size / 1024).toFixed(0) + ' KB', (meta.notes || meta.samples).map(n => Math.round(n.midi)).filter((v, i, a) => a.indexOf(v) === i).join(' '), warn.length ? '\n    ! ' + warn.join('\n    ! ') : '');
}
