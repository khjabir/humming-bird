/* Songs, takes and added instruments, kept on this device only. */
let open; const mem = { songs: new Map(), takes: new Map(), insts: new Map() }; let broken = false;
const start = () => open || (open = new Promise(ok => { let r; try { r = indexedDB.open('humming-bird', 1); } catch { broken = true; return ok(null); } r.onupgradeneeded = () => { for (const s of ['songs', 'takes', 'insts']) r.result.createObjectStore(s, { keyPath: 'id' }); }; r.onsuccess = () => ok(r.result); r.onerror = () => { broken = true; ok(null); }; }));
const tx = async (s, mode, f) => { const d = await start(); if (!d) return f(null); return new Promise((ok, no) => { const t = d.transaction(s, mode), q = f(t.objectStore(s)); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error || new Error('storage')); }); };
const recent = new Map();                                     // the last few takes stay at hand
export const db = {
  get volatile() { return broken; },
  async get(s, id) { if (s === 'takes' && recent.has(id)) return recent.get(id); const v = await tx(s, 'readonly', o => o ? o.get(id) : { result: mem[s].get(id) }); const r = v && v.result !== undefined && broken ? v.result : v; if (s === 'takes' && r) remember(r); return r; },
  async all(s) { const v = await tx(s, 'readonly', o => o ? o.getAll() : { result: [...mem[s].values()] }); return broken ? v.result : v; },
  async keys(s) { const v = await tx(s, 'readonly', o => o ? o.getAllKeys() : { result: [...mem[s].keys()] }); return broken ? v.result : v; },
  async put(s, v) { if (s === 'takes') remember(v); return tx(s, 'readwrite', o => o ? o.put(v) : (mem[s].set(v.id, v), {})); },
  async del(s, id) { recent.delete(id); return tx(s, 'readwrite', o => o ? o.delete(id) : (mem[s].delete(id), {})); }
};
function remember(t) { recent.delete(t.id); recent.set(t.id, t); while (recent.size > 3) recent.delete(recent.keys().next().value); }
export const uid = p => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const prefs = { get(k, d) { try { const v = localStorage.getItem('hb.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('hb.' + k, JSON.stringify(v)); } catch { /* private mode */ } } };
