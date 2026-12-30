"""Renders the website's "same hum in 19 styles" demos through the real studio.
Usage: python3 tools/demo/styles.py      Needs Python Playwright with Chromium, and ffmpeg."""
import base64, functools, http.server, os, subprocess, sys, tempfile, threading
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public')
OUT, SECS = os.path.join(ROOT, 'demo/taps'), 9.5


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
MAKE = """async id => {
  const A = await import('./js/arrange.js'), P = await import('./js/player.js');
  await A.applyStyle(id); await hb.idle();
  if (Catalog.STYLES.find(s => s.id === id).group === 'Dance') A.addBit({ bit: 'boom' }, 0); await hb.idle();
  const r = await P.bounce(44100), n = r.channels[0].length, x = new Int16Array(n * 2), even = Engine.db2a(-14 - Engine.lufs(r.channels, 44100));     // equally loud, so only the style differs
  for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) x[i * 2 + k] = Math.max(-1, Math.min(1, r.channels[k][i] * even)) * 32767;
  hb.change(s => { for (const t of s.tracks) if (t.clips) t.clips = t.clips.filter(c => c.by); s.tracks = s.tracks.filter(t => !t.clips || t.clips.length); });
  const u = new Uint8Array(x.buffer); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s);
}"""
with sync_playwright() as p:
    g = p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required']).new_page()
    g.goto(f'http://127.0.0.1:{srv.server_address[1]}/studio/?do=demo'); g.wait_for_selector('.row'); g.evaluate('hb.idle()'); g.evaluate('hb.stop()')
    g.evaluate('hb.change(s => { s.tracks = [{ ...s.tracks[0], repeat: 1 }]; s.tempoAuto = s.chordsAuto = true; })'); g.evaluate('hb.idle()')
    for s in g.evaluate('Catalog.STYLES.map(s => s.id)'):
        raw = tempfile.mktemp(suffix='.raw'); open(raw, 'wb').write(base64.b64decode(g.evaluate(MAKE, s))); f = os.path.join(OUT, f'style-{s}.mp3')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', '44100', '-ac', '2', '-i', raw, '-t', str(SECS), '-af', f'afade=t=out:st={SECS - 1.2}:d=1.2', '-b:a', '80k', '-map_metadata', '-1', f], check=True); os.remove(raw)
        print(s, g.evaluate('Math.round(hb.song.now.bpm)'), 'bpm', os.path.getsize(f) // 1000, 'KB')
