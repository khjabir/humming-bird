/* Talks to the sound worker. */
import { db } from './db.js';
let w, n = 0; const jobs = new Map(); let dec;
export const decoder = () => dec || (dec = new OfflineAudioContext(1, 1, 44100));
export const decodeAudio = buf => new Promise((ok, no) => { const p = decoder().decodeAudioData(buf, ok, no); if (p && p.then) p.then(ok, no); });
async function serve(d) {
  try {
    let value, tr = [];
    if (d.what === 'decode') { const a = await decodeAudio(d.bytes), c = a.getChannelData(0).slice(); value = { data: c, sr: a.sampleRate }; tr = [c.buffer]; }
    else if (d.what === 'file') { let r; try { r = await fetch('../sounds/' + d.id + '.hum'); } catch { throw new Error('offline'); } if (!r.ok) throw new Error('offline'); value = await r.arrayBuffer(); tr = [value]; } else if (d.what === 'instrument') value = await db.get('insts', d.id);
    else if (d.what === 'track') { const t = await db.get('takes', d.take); value = t && t.track; }
    else if (d.what === 'pcm') { const t = await db.get('takes', d.take); value = { pcm: t.pcm, sr: t.sr }; }
    w.postMessage({ reply: d.ask, value }, tr);
  } catch (e) { w.postMessage({ reply: d.ask, error: String(e.message || e) }); }
}
export function run(op, body = {}, transfer = []) {
  if (!w) { w = new Worker('../engine/worker.js'); w.onmessage = e => { const d = e.data; if (d.ask) return serve(d); const j = jobs.get(d.id); jobs.delete(d.id); if (d.error) j.no(new Error(d.error)); else j.ok(d.value); }; w.onerror = () => { for (const j of jobs.values()) j.no(new Error('engine')); jobs.clear(); w = null; }; }
  return new Promise((ok, no) => { const id = ++n; jobs.set(id, { ok, no }); w.postMessage({ ...body, id, op }, transfer); });
}
