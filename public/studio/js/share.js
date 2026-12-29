/* Getting music out: WAV, MIDI, and a copy of the whole project. */
/* global Engine, Catalog */
import { song, stems, idle, isTune, nameOf, every, spb, len, newSong, mine } from './song.js';
import { bounce, audible } from './player.js';
import { run } from './engine.js';
import { db, uid } from './db.js';
import { sheet, h, glyph } from './ui.js';
const clean = s => (s.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'Humming Bird song');
export async function save(blob, name) {
  const cap = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins;
  if (cap && cap.Filesystem && cap.Share) { const data = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(blob); }), f = await cap.Filesystem.writeFile({ path: name, data, directory: 'CACHE' }); await cap.Share.share({ title: name, url: f.uri }); return; }
  const file = new File([blob], name, { type: blob.type }); if (matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}
export function midiFile() {
  const s = song.now, q = spb(), secs = len(), tr = []; for (const t of s.tracks) { if (!audible(t)) continue; const st = stems.get(t.id); if (!st || !st.notes) continue; const name = nameOf(t);
    if (isTune(t)) { const notes = []; for (let r = 0; r < (t.repeat || 1); r++) for (const n of st.notes) notes.push({ ...n, t: Math.max(0, n.t + (t.start + r * every(t)) * q) }); tr.push({ name, program: (Catalog.byId[t.inst] || { gm: 52 }).gm, notes }); }
    else if (t.kind === 'beat') { const notes = [], pl = t.bars * s.beats * q; for (let z = t.start * q; z < secs - 0.01; z += pl) for (const n of st.notes) if (z + n.t < secs) notes.push({ t: z + n.t, d: 0.1, midi: Catalog.DRUM_NOTE[n.lane] || 38, vel: n.vel }); tr.push({ name, drum: true, notes }); }
    else tr.push({ name, program: (Catalog.byId[t.inst] || { gm: 0 }).gm, notes: st.notes.map(n => ({ ...n, t: n.t + t.start * q, vel: Math.max(0.2, 0.85 + n.vel / 40) })) }); }
  return new Blob([Engine.midi(tr, s.bpm, s.beats)], { type: 'audio/midi' });
}
/* a project copy: a header with the song, then the raw takes */
export async function pack() {
  const s = JSON.parse(JSON.stringify(song.now)), ids = [...new Set(s.tracks.filter(isTune).map(t => t.take))], parts = [], takes = [], insts = []; for (const id of ids) { const t = await db.get('takes', id); if (t) { takes.push({ id, sr: t.sr, n: t.pcm.length }); parts.push(new Uint8Array(t.pcm.buffer, t.pcm.byteOffset, t.pcm.byteLength)); } }
  for (const id of new Set(s.tracks.map(t => t.inst).filter(i => i.startsWith('mine-')))) { const m = await db.get('insts', id); if (m) insts.push({ ...m, notes: m.notes.map(n => ({ ...n, _env: undefined, H: [...n.H], B: [...n.B], c: [...n.c], a: [...n.a] })), _dyn: undefined }); }
  const head = new TextEncoder().encode(JSON.stringify({ app: 'humming-bird', v: 1, song: s, takes, insts })), len4 = new Uint8Array(new Uint32Array([head.length]).buffer); return new Blob([new TextEncoder().encode('HBRD'), len4, head, ...parts], { type: 'application/octet-stream' });
}
export async function unpack(buf) {
  const u = new Uint8Array(buf); if (new TextDecoder().decode(u.subarray(0, 4)) !== 'HBRD') throw new Error('type'); const n = new DataView(buf).getUint32(4, true), m = JSON.parse(new TextDecoder().decode(u.subarray(8, 8 + n))); let o = 8 + n; const map = {}; if (m.app !== 'humming-bird') throw new Error('type');
  for (const i of m.insts || []) { for (const q of i.notes) { q.H = Uint8Array.from(q.H); q.B = Uint8Array.from(q.B); q.c = Int8Array.from(q.c); q.a = Int8Array.from(q.a); } await db.put('insts', i); mine.set(i.id, i); }
  for (const t of m.takes) { const pcm = new Int16Array(buf.slice(o, o + t.n * 2)); o += t.n * 2; const id = uid('take'), info = await run('analyse', { take: id, pcm, sr: t.sr }); await db.put('takes', { id, pcm, sr: t.sr, track: info.track, made: Date.now() }); map[t.id] = id; }
  const s = { ...newSong(), ...m.song, id: uid('song'), updated: Date.now() }; for (const t of s.tracks) { t.id = uid(t.kind); if (t.take) t.take = map[t.take]; } await db.put('songs', s); return s;
}
export function openShare() {
  const name = clean(song.now.name), say = h('p', { class: 'hint', role: 'status' }); const card = (g, title, note, f) => { const b = h('button', { class: 'card', type: 'button', onclick: async () => { if (b.disabled) return; b.classList.add('busy'); b.disabled = true; say.textContent = 'Making your file…'; try { await idle(); await f(); say.textContent = ''; } catch (e) { say.textContent = 'That didn’t work. ' + (e.message || ''); } b.disabled = false; b.classList.remove('busy'); } }, h('span', { class: 'cg', html: glyph(g) }), h('span', {}, h('b', {}, title), h('small', {}, note))); return b; };
  sheet('Save your song', [card('wave', 'Audio', 'WAV, full quality. Plays anywhere.', async () => { const r = await bounce(), b = await run('wav', { channels: r.channels, sr: r.sr }, r.channels.map(c => c.buffer)); await save(new Blob([b], { type: 'audio/wav' }), name + '.wav'); }), card('chord', 'Notes', 'MIDI, for GarageBand, Ableton, FL Studio or a score.', async () => save(midiFile(), name + '.mid')), card('copy', 'Project copy', 'Everything, still editable. Open it in Humming Bird on another device.', async () => save(await pack(), name + '.hummingbird')), say, h('p', { class: 'hint' }, nc() ? 'This song uses ' + nc() + ', which may only be shared non-commercially, with credit to the player. Every other sound is free to use, some with credit.' : 'You may use this song however you like. Some sounds ask for a credit: see “Sounds and credits” on the songs page.')]);
}
const nc = () => [...new Set(song.now.tracks.map(t => Catalog.byId[t.inst]).filter(i => i && (Catalog.CREDITS[i.credit] || {}).nc).map(i => 'the ' + i.name.toLowerCase()))].join(' and ');
