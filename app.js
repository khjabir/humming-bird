/* Musix app: recording, picking, drawing and playback. The sound work happens in engine.js. */
{
const M = Musix, $ = id => document.getElementById(id), SR = M.SR, body = document.body;
const LIST = [
  ['nadaswaram', 'Nadaswaram', 'Indian'], ['shehnai', 'Shehnai', 'Indian'], ['bansuri', 'Bansuri', 'Indian'], ['sarangi', 'Sarangi', 'Indian'], ['veena', 'Veena', 'Indian'], ['sitar', 'Sitar', 'Indian'], ['harmonium', 'Harmonium', 'Indian'],
  ['violin', 'Violin', 'Strings'], ['cello', 'Cello', 'Strings'], ['erhu', 'Erhu', 'Strings'], ['guitar', 'Acoustic guitar', 'Strings'], ['harp', 'Harp', 'Strings'], ['zither', 'Zither', 'Strings'],
  ['flute', 'Flute', 'Wind'], ['recorder', 'Wooden flute', 'Wind'], ['clarinet', 'Clarinet', 'Wind'], ['oboe', 'Oboe', 'Wind'], ['saxophone', 'Saxophone', 'Wind'], ['trumpet', 'Trumpet', 'Wind'], ['trombone', 'Trombone', 'Wind'],
  ['piano', 'Piano', 'Keys'], ['accordion', 'Accordion', 'Keys'], ['marimba', 'Marimba', 'Keys'], ['vibraphone', 'Vibraphone', 'Keys'], ['kalimba', 'Kalimba', 'Keys']
].map(([id, name, fam]) => ({ id, name, fam }));
const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const CREDITS = [
  ['Nadaswaram', 'Dr. Sheik Chinna Moulana, IGNCA, National Cultural Audiovisual Archives. Changed: tones measured from the unaccompanied parts, treble restored, re-synthesised', 'CC BY-NC 4.0, not for commercial use', 'https://archive.org/details/dni.ncaa.IGNCA-KNC_4_1_91_ATS_313-SP'],
  ['Sarangi', 'Ustad Sarwar Hussain Khan, IGRMS Bhopal, National Cultural Audiovisual Archives. Changed: tones measured from the unaccompanied parts, re-synthesised', 'CC BY-NC 4.0, not for commercial use', 'https://archive.org/details/dni.ncaa.IGRMS-DA_18-DAT'],
  ['Veena', 'L. Ramakrishnan, raga Kiravani', 'public domain', 'https://archive.org/details/LR_kIravANI'],
  ['Bansuri', 'Two players’ own recordings on Wikimedia Commons, small bansuri by Prithoo', 'public domain', 'https://commons.wikimedia.org/wiki/File:Bansuri_sample_E_bass.ogg'],
  ['Violin, cello, flute, clarinet, oboe, saxophone, trumpet, trombone, accordion', 'TinySOL, recorded at Ircam, Paris (Cella, Ghisi, Lostanlen, Lévy, Fineberg, Maresz)', 'CC BY 4.0', 'https://zenodo.org/records/3685367'],
  ['Sitar, shehnai', 'Dr. Narayan Bhagawan Raikar, Discord SFZ GM Bank', 'CC0', 'https://github.com/sfzinstruments/Discord-SFZ-GM-Bank'],
  ['Acoustic guitar', 'Jeff Learman, Discord SFZ GM Bank', 'CC0', 'https://github.com/sfzinstruments/Discord-SFZ-GM-Bank'],
  ['Harmonium', 'Euterpea Studio, Yale University', 'CC0', 'https://github.com/evanyerburgh/euterpea-harmonium'],
  ['Erhu', 'AliExpress Erhu, sfzinstruments', 'CC0', 'https://github.com/sfzinstruments/aliexpress-erhu'],
  ['Piano, harp, zither (đàn tranh), wooden flute (tenor recorder), marimba, vibraphone, kalimba', 'Versilian Community Sample Library', 'CC0', 'https://github.com/sgossner/VCSL'],
  ['Sample voice', 'VocalSet (Wilkins, Seetharaman, Wahl, Pardo), singing “Row, Row, Row Your Boat”', 'CC BY 4.0', 'https://zenodo.org/records/1193957']
];
const st = { id: 'violin', octave: 0, ab: 'inst', track: null, res: null, voice: null, dur: 0, sample: true };
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('musix.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('musix.' + k, JSON.stringify(v)); } catch { } } };
const say = t => { $('note').textContent = t; };

/* ---------- worker: keeps the screen live while a tune is rendered ---------- */
function core(M, post) {
  const I = {}; let T = null;
  return d => {
    try {
      if (d.t === 'inst') I[d.id] = d.inst;
      else if (d.t === 'voice') { T = M.trackPitch(d.x, d.sr); post({ t: 'track', n: d.n, phrases: M.phrases(T).map(p => ({ t: p.a / M.FPS, pitch: p.pitch })) }); }
      else if (d.t === 'render') {
        const o = { ...d.o }; if (o.key === 'auto') o.key = o.scale === 'chromatic' ? 0 : M.fitKey(T, o.scale);
        const r = M.render(T, I[d.id], o); post({ t: 'done', n: d.n, id: d.id, L: r.channels[0], R: r.channels[1], key: o.key, perf: { shift: r.perf.shift, phrases: r.perf.phrases.map(p => ({ t: p.t, midi: p.midi, rel: p.rel, notes: p.notes.map(e => ({ a: e.a, b: e.b })) })) } }, [r.channels[0].buffer, r.channels[1].buffer]);
      } else if (d.t === 'learn') { const m = M.learn(d.x, d.sr, d.meta); post({ t: 'learned', m: m.error ? m : M.pack(m) }); }
    } catch (e) { post({ t: 'fail', for: d.t, n: d.n, msg: String(e && e.message || e) }); }
  };
}
let send;
try {
  const url = URL.createObjectURL(new Blob([`const M=(${M.source})();onmessage=(h=>e=>h(e.data))((${core})(M,(m,x)=>postMessage(m,x||[])));`], { type: 'text/javascript' }));
  const w = new Worker(url); w.onmessage = e => got(e.data); let dead = false; const queue = [];
  w.onerror = () => { if (dead) return; dead = true; const h = core(M, got); send = d => setTimeout(() => h(d), 30); queue.splice(0).forEach(send); };
  send = d => { if (queue.length < 40) queue.push(d); w.postMessage(d); };
} catch { const h = core(M, m => got(m)); send = d => setTimeout(() => h(d), 30); }

/* ---------- instruments ---------- */
const decode = async bytes => { const c = new OfflineAudioContext(1, 1, SR), b = await c.decodeAudioData(bytes), x = new Float32Array(b.length); for (let k = 0; k < b.numberOfChannels; k++) { const d = b.getChannelData(k); for (let i = 0; i < x.length; i++) x[i] += d[i] / b.numberOfChannels; } return x; };
const waiting = {}, ready = {};
M.add = m => waiting[m.id] && waiting[m.id](m);
const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('load')); document.head.append(s); });
function need(id) {
  if (ready[id]) return ready[id];
  return ready[id] = (async () => {
    const mine = my.find(m => m.id === id); let m = mine;
    if (!mine) { const p = new Promise(r => waiting[id] = r); await script('instruments/' + id + '.js'); m = await p; }
    if (m.kind === 'sustain') m = M.unpack(m); else m = { ...m, samples: await Promise.all(m.samples.map(async s => M.pluckSample(await decode(M.unb64(s.mp3).buffer), SR, s.midi, s.dyn))) };
    send({ t: 'inst', id, inst: m });
  })().catch(e => { delete ready[id]; throw e; });
}

/* ---------- instruments people add ---------- */
let my = [];
const idb = () => new Promise((ok, no) => { const r = indexedDB.open('musix', 1); r.onupgradeneeded = () => r.result.createObjectStore('inst', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const dbDo = async (mode, f) => { const d = await idb(); return new Promise((ok, no) => { const t = d.transaction('inst', mode), r = f(t.objectStore('inst')); t.oncomplete = () => ok(r && r.result); t.onerror = () => no(t.error); }); };

function drawPick() {
  const fams = ['Indian', 'Strings', 'Wind', 'Keys'], label = { Indian: 'Indian', Strings: 'Strings', Wind: 'Wind and brass', Keys: 'Keys and mallets', Mine: 'Yours' }, box = $('pick'); box.textContent = '';
  const all = [...LIST, ...my.map(m => ({ id: m.id, name: m.name, fam: 'Mine' }))]; if (my.length) fams.unshift('Mine');
  for (const f of fams) {
    const d = document.createElement('div'), h = document.createElement('h2'); h.textContent = label[f]; d.append(h);
    for (const i of all.filter(i => i.fam === f)) { const b = document.createElement('button'); b.textContent = i.name; b.dataset.id = i.id; b.setAttribute('aria-pressed', i.id === st.id); b.onclick = () => choose(i.id); d.append(b); }
    if (f === 'Mine') { const r = document.createElement('button'); r.className = 'drop'; r.textContent = 'Remove the selected one'; r.hidden = !my.some(m => m.id === st.id); r.onclick = removeMine; d.append(r); }
    box.append(d);
  }
}
const info = id => LIST.find(i => i.id === id) || { ...my.find(m => m.id === id), fam: 'Mine' };
function choose(id) {
  st.id = id; const i = info(id); body.dataset.fam = i.fam; store.set('inst', id);
  const solo = i.fam === 'Mine' ? `your ${i.name}` : `the ${i.name.toLowerCase()}`; $('title').textContent = `Hum a tune, hear it on ${solo}`; drawPick(); draw(); render();
}
async function removeMine() { const id = st.id; my = my.filter(m => m.id !== id); delete ready[id]; try { await dbDo('readwrite', s => s.delete(id)); } catch { } choose('violin'); }

/* ---------- render ---------- */
let job = 0, vjob = 0, timer = 0;
const opts = () => ({ correct: $('correct').value / 100, expression: $('expression').value / 100, room: $('room').value / 100, scale: $('scale').value, key: $('key').value === 'auto' ? 'auto' : +$('key').value, octave: st.octave });
function render() { clearTimeout(timer); timer = setTimeout(async () => { if (!st.track) return; const n = ++job, id = st.id; if (!st.track.length) return; say(`Playing it on the ${info(id).name.toLowerCase()}…`); try { await need(id); if (n === job) send({ t: 'render', id, o: opts(), n }); } catch { if (n === job) say('That instrument could not be loaded. Check that the instruments folder sits next to index.html.'); } }, 90); }
function got(m) {
  if (m.t === 'track') { if (m.n !== vjob) return; st.track = m.phrases; if (!m.phrases.length) { st.res = null; say('No clear tune in that recording. Hum a little louder and closer to the microphone, then record again.'); draw(); buttons(); return; } render(); }
  else if (m.t === 'done') {
    if (m.n !== job) return; const at = playing ? position() : 0, was = !!playing; st.res = m; $('key').options[0].textContent = $('scale').value === 'chromatic' ? 'Any' : `Auto: ${NOTES[m.key]}`;
    const b = audio().createBuffer(2, m.L.length, SR); b.copyToChannel(m.L, 0); b.copyToChannel(m.R, 1); st.buf = b; st.dur = Math.max(st.voice.length / SR, 0.1);
    say(st.sample ? 'This is a sample voice. Record your own tune to replace it.' : ''); buttons(); draw(); if (was) start(at);
  } else if (m.t === 'learned') learned(m.m);
  else if (m.t === 'fail') { if (m.for === 'learn') learned({ error: 'fail' }); else say('Something went wrong while making the sound. Try a shorter recording.'); }
}
async function useVoice(x, sample) {
  stop(); st.sample = !!sample; st.voice = x; st.res = null; st.track = null; const p = x.reduce((a, v) => Math.max(a, Math.abs(v)), 1e-6), g = Math.min(8, 0.8 / p), b = audio().createBuffer(1, x.length, SR), c = b.getChannelData(0); for (let i = 0; i < x.length; i++) c[i] = x[i] * g; st.voiceBuf = b; st.dur = x.length / SR;
  buttons(); draw(); say('Finding your tune…'); send({ t: 'voice', x, sr: SR, n: ++vjob });
}

/* ---------- playback ---------- */
let ac = null, playing = null; const audio = () => ac || (ac = new (window.AudioContext || window.webkitAudioContext)());
const position = () => playing ? Math.min(st.dur + 1, playing.from + Math.max(0, ac.currentTime - playing.t0)) : 0;
const mix = () => ({ inst: [1, 0], both: [0.8, 0.45], voice: [0, 0.9] })[st.ab];
function start(from = 0) {
  stop(true); const c = audio(); c.resume(); const t0 = c.currentTime + 0.05, [gi, gv] = mix(), mk = (b, v) => { const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; g.gain.value = v; s.connect(g).connect(c.destination); s.start(t0, Math.min(from, b.duration)); return { s, g }; };
  const i = mk(st.buf, gi), v = mk(st.voiceBuf, gv); playing = { i, v, t0, from }; i.s.onended = () => { if (playing && playing.i === i) stop(); }; body.classList.add('playing'); $('play').lastElementChild.textContent = 'Stop'; tick();
}
function stop(quiet) { if (!playing) return; const p = playing; playing = null; for (const k of [p.i, p.v]) { k.s.onended = null; try { k.s.stop(); } catch { } } if (!quiet) { body.classList.remove('playing'); $('play').lastElementChild.textContent = 'Play'; draw(); } }
function tick() { if (!playing && !rec) return; draw(); requestAnimationFrame(tick); }
function buttons() { $('play').disabled = !st.res || !!rec; $('save').disabled = !st.res || !!rec; }

/* ---------- recording ---------- */
let rec = null;
function livePitch(b, sr) {                      // quick estimate, only for the line you see while humming
  let e = 0; for (const v of b) e += v * v; e = Math.sqrt(e / b.length); if (e < 0.004) return null; const n = 1024, lo = Math.floor(sr / 1000), hi = Math.min(b.length - n - 1, Math.floor(sr / 70)); let mx = 0; const c = new Float32Array(hi + 2);
  for (let l = lo; l <= hi; l++) { let a = 0, p = 0, q = 0; for (let i = 0; i < n; i += 2) { a += b[i] * b[i + l]; p += b[i] * b[i]; q += b[i + l] * b[i + l]; } c[l] = a / Math.sqrt(p * q + 1e-12); if (c[l] > mx) mx = c[l]; }
  if (mx < 0.8) return null; for (let l = lo + 1; l < hi; l++) if (c[l] > 0.93 * mx && c[l] >= c[l - 1] && c[l] >= c[l + 1]) return [M.midiOf(sr / l), e]; return null;
}
async function record() {
  if (rec) return rec.stop(); stop();
  if (!navigator.mediaDevices || !window.MediaRecorder) return say('This browser will not share the microphone here. Open Musix with “Start Musix”, or use an audio file.');
  let ms; try { ms = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); } catch (e) { return say(e.name === 'NotFoundError' ? 'No microphone found. Plug one in, or use an audio file.' : 'The microphone is blocked. Allow it for this page in your browser, or use an audio file.'); }
  const c = audio(); await c.resume(); const an = c.createAnalyser(); an.fftSize = 4096; const src = c.createMediaStreamSource(ms); src.connect(an);
  const mr = new MediaRecorder(ms), parts = [], buf = new Float32Array(4096), t0 = performance.now(); mr.ondataavailable = e => e.data.size && parts.push(e.data);
  const max = setTimeout(() => rec && rec.stop(), 120000), poll = setInterval(() => { an.getFloatTimeDomainData(buf); const p = livePitch(buf, c.sampleRate); rec.line.push([(performance.now() - t0) / 1000, p && p[0], p ? p[1] : 0]); }, 30);
  rec = { line: [], t0, stop() { clearTimeout(max); clearInterval(poll); mr.stop(); } };
  mr.onstop = async () => { ms.getTracks().forEach(t => t.stop()); src.disconnect(); rec = null; body.classList.remove('live'); $('rec').lastElementChild.textContent = 'Record again'; buttons(); try { const x = await decode(await new Blob(parts, { type: mr.mimeType }).arrayBuffer()); if (x.length < SR * 0.4) return say('That was too short. Hum for a second or more.'); useVoice(x); } catch { say('That recording could not be read. Try once more, or use an audio file.'); } };
  mr.start(250); body.classList.add('live'); $('rec').lastElementChild.textContent = 'Stop'; say('Listening. Hum or sing your tune.'); buttons(); tick();
}
async function openFile(f) { if (!f) return; say('Reading the file…'); try { let x = await decode(await f.arrayBuffer()); const cut = x.length > SR * 120; if (cut) x = x.slice(0, SR * 120); await useVoice(x); } catch { say('That file could not be read as audio. Try an MP3, WAV or M4A.'); } }

/* ---------- drawing ---------- */
const cv = $('graph'), g2 = cv.getContext('2d');
function draw() {
  const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1); if (!w) return; if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = g2, cs = getComputedStyle(body), on = cs.getPropertyValue('--on').trim(), rib = cs.getPropertyValue('--ribbon').trim(); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); g.lineJoin = g.lineCap = 'round';
  const pad = Math.max(56, Math.min(90, w * 0.07)), right = 18; let lo = 99, hi = 0, from = 0, len = st.dur || 8;
  if (rec) { const now = (performance.now() - rec.t0) / 1000; len = 9; from = Math.max(0, now - 8.4); lo = 48; hi = 72; const ps = rec.line.filter(p => p[1] && p[0] >= from).map(p => p[1]); if (ps.length) { lo = Math.min(...ps); hi = Math.max(...ps); } }
  else if (st.res) for (const p of st.res.perf.phrases) for (let i = 0; i < p.midi.length; i += 6) { if (p.midi[i] < lo) lo = p.midi[i]; if (p.midi[i] > hi) hi = p.midi[i]; }
  else if (st.track) for (const p of st.track) for (let i = 0; i < p.pitch.length; i += 6) { if (p.pitch[i] < lo) lo = p.pitch[i]; if (p.pitch[i] > hi) hi = p.pitch[i]; }
  if (lo > hi) { lo = 57; hi = 69; } const mid = (lo + hi) / 2, span = Math.max(12, hi - lo + 4); lo = mid - span / 2; hi = mid + span / 2;
  const X = t => pad + (t - from) / len * (w - pad - right), Y = m => h - 14 - (m - lo) / (hi - lo) * (h - 28), big = (h - 28) / (hi - lo);
  g.font = '500 13px "Anek Latin",system-ui,sans-serif'; g.textBaseline = 'middle';
  for (let m = Math.ceil(lo); m <= hi; m++) { const nat = ![1, 3, 6, 8, 10].includes(m % 12); if (!nat) continue; g.globalAlpha = m % 12 === 0 ? 0.5 : 0.2; g.strokeStyle = on; g.lineWidth = 1; g.beginPath(); g.moveTo(pad, Y(m)); g.lineTo(w, Y(m)); g.stroke(); if (big > 9 || m % 12 === 0) { g.globalAlpha = 0.85; g.fillStyle = on; g.textAlign = 'right'; g.fillText(NOTES[m % 12] + (Math.floor(m / 12) - 1), pad - 10, Y(m)); } }
  g.globalAlpha = 1;
  if (rec) { g.strokeStyle = on; let pen = false, pm = 0; for (const [t, m, e] of rec.line) { if (t < from || !m || (pen && Math.abs(m - pm) > 7)) { pen = false; if (!m || t < from) continue; } const x = X(t), y = Y(m); if (!pen) { g.beginPath(); g.moveTo(x, y); pen = true; g.arc(x, y, 0.5, 0, 7); } else { g.lineWidth = 2 + Math.min(12, e * 60); g.lineTo(x, y); g.stroke(); g.beginPath(); g.moveTo(x, y); } pm = m; } return; }
  const pos = playing ? position() : -1;
  if (st.res) {
    const kind = body.dataset.fam, id = st.res.id;
    for (const p of st.res.perf.phrases) {
      const n = p.midi.length, step = Math.max(1, Math.floor(n / ((w * n / 200 / len) || 1) / 1.5)), th = i => { const e = p.rel[Math.min(n - 1, i)]; let v = Math.max(3, 24 * Math.pow(10, e / 34)); if (PLUCK.has(id)) { const q = p.notes.find(q => i >= q.a && i < q.b) || p.notes[p.notes.length - 1]; v = Math.max(3, 24 * Math.exp(-(i - q.a) / 80)); } return v; };
      const shape = (a, b) => { g.beginPath(); for (let i = a; i < b; i += step) g[i === a ? 'moveTo' : 'lineTo'](X(p.t + i / 200), Y(p.midi[i]) - th(i) / 2); for (let i = b - 1; i >= a; i -= step) g.lineTo(X(p.t + i / 200), Y(p.midi[i]) + th(i) / 2); g.closePath(); };
      g.fillStyle = rib; const at = pos < 0 ? n : Math.max(0, Math.min(n, Math.round((pos - p.t) * 200)));
      if (at > 1) { g.globalAlpha = 1; shape(0, at); g.fill(); } if (at < n - 1) { g.globalAlpha = 0.45; shape(at, n); g.fill(); } g.globalAlpha = 1;
    }
  }
  if (st.track) { g.strokeStyle = on; g.lineWidth = 1.6; g.globalAlpha = 0.95; const sh = st.res ? st.res.perf.shift : 0; st.track.forEach((p, k) => { const q = st.res && st.res.perf.phrases[k]; let ex = 0; if (q) { let d = 0; for (let i = 0; i < p.pitch.length; i += 8) d += q.midi[i] - p.pitch[i] - sh; ex = Math.round(d / (p.pitch.length / 8) / 12) * 12; } g.beginPath(); for (let i = 0; i < p.pitch.length; i += 2) g[i ? 'lineTo' : 'moveTo'](X(p.t + i / 200), Y(p.pitch[i] + sh + ex)); g.stroke(); }); g.globalAlpha = 1; }
  if (pos >= 0 && pos <= len) { g.strokeStyle = on; g.lineWidth = 2; g.beginPath(); g.moveTo(X(pos), 4); g.lineTo(X(pos), h - 4); g.stroke(); }
}
const PLUCK = new Set(['veena', 'sitar', 'guitar', 'harp', 'zither', 'piano', 'marimba', 'vibraphone', 'kalimba']);
cv.addEventListener('pointerdown', e => { if (!st.res || rec) return; const r = cv.getBoundingClientRect(), pad = Math.max(56, Math.min(90, r.width * 0.07)); start(Math.max(0, Math.min(st.dur - 0.05, (e.clientX - r.left - pad) / (r.width - pad - 18) * st.dur))); });
new ResizeObserver(draw).observe(cv);

/* ---------- learn ---------- */
let mineX = null;
async function mineFile(f) { if (!f) return; $('myDrop').textContent = f.name; $('myNote').textContent = 'Reading the recording…'; $('myGo').disabled = true; try { mineX = await decode(await f.arrayBuffer()); if (mineX.length > SR * 180) mineX = mineX.slice(0, SR * 180); $('myNote').textContent = ''; $('myGo').disabled = false; } catch { $('myNote').textContent = 'That file could not be read as audio. Try an MP3, WAV or M4A.'; } }
async function learned(m) {
  $('myGo').disabled = false; if (m.error) { $('myNote').textContent = { short: 'Not enough clear notes in there. Use a longer solo recording, without drums or drone.', few: 'Too few different notes. Use a recording that moves between low and high.' }[m.error] || 'That recording could not be learned. Try another one.'; return; }
  my.push(m); try { await dbDo('readwrite', s => s.put(m)); } catch { } $('add').close(); choose(m.id);
}

/* ---------- wiring ---------- */
$('rec').onclick = record; $('play').onclick = () => playing ? stop() : start();
$('file').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
for (const ev of ['dragover', 'dragleave', 'drop']) $('stage').addEventListener(ev, e => { e.preventDefault(); $('stage').classList.toggle('over', ev === 'dragover'); if (ev === 'drop') openFile(e.dataTransfer.files[0]); });
document.querySelectorAll('[name=ab]').forEach(r => r.onchange = () => { st.ab = r.value; if (playing) { const [a, b] = mix(), t = ac.currentTime; playing.i.g.gain.setTargetAtTime(a, t, 0.02); playing.v.g.gain.setTargetAtTime(b, t, 0.02); } });
$('save').onclick = async () => {
  const L = st.buf.getChannelData(0), R = st.buf.getChannelData(1), blob = new Blob([M.wav([L, R], SR)], { type: 'audio/wav' }), name = `musix-${info(st.id).name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.wav`;
  if (window.claude && window.claude.use) { const d = await window.claude.use('downloads'); if (d) { try { await d.save({ filename: name, data: blob }); } catch { say('The file was not saved.'); } return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
};
const out = id => { document.querySelector(`output[for=${id}]`).textContent = $(id).value + '%'; };
for (const id of ['correct', 'expression', 'room']) { $(id).value = store.get(id, $(id).value); out(id); $(id).oninput = () => { out(id); store.set(id, $(id).value); render(); }; }
$('key').append(new Option('Any', 'auto'), ...NOTES.map((n, i) => new Option(n, i))); for (const id of ['scale', 'key']) { $(id).value = store.get(id, $(id).value); $(id).onchange = () => { store.set(id, $(id).value); keyState(); render(); }; }
const keyState = () => { const c = $('scale').value === 'chromatic'; $('key').disabled = c; if (c) $('key').value = 'auto'; }; keyState();
const oct = d => { st.octave = Math.max(-2, Math.min(2, st.octave + d)); $('oct').textContent = (st.octave > 0 ? '+' : '') + st.octave; render(); }; $('octDown').onclick = () => oct(-1); $('octUp').onclick = () => oct(1);
$('addOpen').onclick = () => { mineX = null; $('myGo').disabled = true; $('myDrop').textContent = 'Choose a recording'; $('myNote').textContent = ''; $('add').showModal(); };
$('myFile').onchange = e => { mineFile(e.target.files[0]); e.target.value = ''; }; for (const ev of ['dragover', 'drop']) $('myDrop').addEventListener(ev, e => { e.preventDefault(); if (ev === 'drop') mineFile(e.dataTransfer.files[0]); });
$('myGo').onclick = () => { $('myGo').disabled = true; $('myNote').textContent = 'Learning the sound…'; send({ t: 'learn', x: mineX, sr: SR, meta: { id: 'mine-' + Date.now(), name: $('myName').value.trim() || 'My instrument' } }); };
$('add').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'myName') e.preventDefault(); });
addEventListener('keydown', e => { if (e.target.closest('input,select,button,dialog,summary') || e.metaKey || e.ctrlKey) return; if (e.code === 'Space' && !$('play').disabled) { e.preventDefault(); playing ? stop() : start(); } else if (e.key === 'r') record(); });
$('credits').append(...CREDITS.map(([a, b, c, u]) => { const p = document.createElement('p'), l = document.createElement('a'); l.href = u; l.textContent = b; p.append(a + ': ', l, `, ${c}.`); return p; }), Object.assign(document.createElement('p'), { textContent: 'Your voice is processed on this device. Nothing is uploaded.' }));

(async () => {
  try { my = await dbDo('readonly', s => s.getAll()) || []; } catch { my = []; }
  const want = store.get('inst', 'violin'); choose([...LIST, ...my].some(i => i.id === want) ? want : 'violin');
  M.sampleVoice = async s => { try { const x = await decode(M.unb64(s).buffer); if (!st.voice && !rec) useVoice(x, true); } catch { } }; script('sample/voice.js').catch(() => say('Press Record and hum a tune.'));
})();
window.musixState = st;
}
