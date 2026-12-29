"""Draws the Humming Bird logo and exports every size the website and the apps need.
Usage: python3 tools/brand.py      Needs rsvg-convert, fonttools and brotli."""
import math, os, subprocess, tempfile
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'public/brand')
P=dict(bg=None,body='#006A5B',dark='#003F39',throat='#E3124B',wing='#10B39C',beak='#08302C',white='#FFF8E6',eye='#08302C')
def bars(wing=0,spread=17.5,L=(220,246,206,222,174,156),w=22,px=246,py=262,r0=88,a0=-83,color='#10B39C'):
    o=''
    for i,l in enumerate(L):
        a=math.radians(a0-i*spread+wing); c,s=math.cos(a),math.sin(a)
        o+=f'<line x1="{px+c*r0:.1f}" y1="{py+s*r0:.1f}" x2="{px+c*l:.1f}" y2="{py+s*l:.1f}"/>'
    return f'<g stroke="{color}" stroke-width="{w}" stroke-linecap="round">{o}</g>'
def bird(rx=116,size=512,pad=0,mono=None,**k):
    q={**P,**k}
    if mono: q.update(body=mono,dark=mono,throat=mono,wing=mono,beak=mono)
    s=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="{size}" height="{size}" fill="none">'
    if q['bg']: s+=f'<rect width="512" height="512" rx="{rx}" fill="{q["bg"]}"/>'
    sc=1-pad; s+=f'<g transform="translate({256*pad:.1f} {256*pad:.1f}) scale({sc})">'
    s+=bars(color=q['wing'],**(dict(spread=26,L=(238,232,206,172),w=40,r0=104,a0=-88) if q.get('small') else {}))
    s+=f'<path d="M172 352C148 390 116 424 74 448c36 3 66-4 88-16-9 17-20 31-34 43 52-10 90-48 112-90z" fill="{q["dark"]}"/>'
    s+=f'<path d="M350 148c-35-1-62 23-70 58-6 27-22 45-46 67-33 30-62 62-70 100 29 25 80 18 118-13 48-38 68-86 73-124 3-15 17-25 30-39 6-27-8-48-35-49z" fill="{q["body"]}"/>'
    s+=f'<path d="M385 197c-11 14-26 24-30 40-3 24-11 47-23 67-17-17-23-43-14-68 10-25 37-38 67-39z" fill="{q["throat"]}"/>' if not mono else ''
    s+=f'<path d="M381 172c38-6 73-15 107-33-26 27-64 47-104 54 2-8 1-15-3-21z" fill="{q["beak"]}"/>'
    s+=(f'<circle cx="350" cy="179" r="11" fill="{q["white"]}"/><circle cx="352.500" cy="179" r="6.2" fill="{q["eye"]}"/>' if not mono else f'<circle cx="350" cy="179" r="9" fill="{q["bg"] or "#fff"}"/>')
    return s+'</g></svg>'

def splash(W, H):
    s = min(W, H) * .34; return f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}"><rect width="{W}" height="{H}" fill="#FFC629"/><g transform="translate({(W - s) / 2} {(H - s) / 2}) scale({s / 512})" fill="none">{inner(bird())}</g></svg>'
NIGHT = dict(body='#17C3A2', dark='#0B8B78', wing='#8FF0D8', beak='#FFF3D6', eye='#06332E')
def write(p, t): open(os.path.join(OUT, p), 'w').write(t)
def png(svg, p, size, w=None):
    p = p if os.path.isabs(p) else os.path.join(OUT, p); os.makedirs(os.path.dirname(p), exist_ok=True)
    with tempfile.NamedTemporaryFile('w', suffix='.svg', delete=False) as f: f.write(svg)
    subprocess.run(['rsvg-convert', '-h', str(size), *(['-w', str(w)] if w else []), f.name, '-o', p], check=True); os.unlink(f.name)
def words(text, size, font):
    x, d = 0, ''; gs, cm = font.getGlyphSet(), font.getBestCmap(); k = size / font['head'].unitsPerEm
    for ch in text: g = gs[cm[ord(ch)]]; pen = SVGPathPen(gs, ntos=lambda v: f'{v:.1f}'.rstrip('0').rstrip('.')); g.draw(TransformPen(pen, (k, 0, 0, -k, x, 0))); d += pen.getCommands(); x += g.width * k - size * .012
    return d, x
def inner(s): return s.split('fill="none">', 1)[1][:-6]
if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); Y = '#FFC629'
    write('mark.svg', bird()); write('mark-night.svg', bird(**NIGHT)); write('icon.svg', bird(bg=Y, pad=.08)); write('favicon.svg', bird(bg=Y, pad=.02, small=True))
    for n in (192, 512): png(bird(bg=Y, pad=.08), f'icon-{n}.png', n)
    png(bird(bg=Y, pad=.24, rx=0), 'maskable-512.png', 512); png(bird(bg=Y, pad=.1, rx=0), 'apple-touch-icon.png', 180); png(bird(bg=Y, pad=.02, small=True), 'favicon-32.png', 32)
    f = instantiateVariableFont(TTFont(os.path.join(ROOT, 'public/fonts/anek-latin.woff2')), {'wght': 800, 'wdth': 125}); d, w = words('Humming Bird', 150, f)
    for name, col, ink in (('logo', {}, '#06332E'), ('logo-night', NIGHT, '#FFF8E6')):
        write(name + '.svg', f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {330 + w:.0f} 300" fill="none"><g transform="translate(0 6) scale(.56)">{inner(bird(**col))}</g><path transform="translate(306 196)" d="{d}" fill="{ink}"/></svg>')
    # app stores and native projects
    A = os.path.join(ROOT, 'android/app/src/main/res'); I = os.path.join(ROOT, 'ios/App/App/Assets.xcassets')
    if os.path.isdir(A):
        for dpi, k in dict(mdpi=1, hdpi=1.5, xhdpi=2, xxhdpi=3, xxxhdpi=4).items():
            d = f'{A}/mipmap-{dpi}/'; png(bird(bg=Y, pad=.08), d + 'ic_launcher.png', int(48 * k)); png(bird(bg=Y, pad=.16, rx=256), d + 'ic_launcher_round.png', int(48 * k)); png(bird(pad=.42), d + 'ic_launcher_foreground.png', int(108 * k))
        for dp, _, fs in os.walk(A):
            for n in fs:
                if n == 'splash.png':
                    q = os.path.join(dp, n); out = subprocess.run(['identify', '-format', '%w %h', q], capture_output=True, text=True).stdout.split(); W, H = map(int, out); png(splash(W, H), q, H, W)
    if os.path.isdir(I):
        png(bird(bg=Y, pad=.1, rx=0), I + '/AppIcon.appiconset/AppIcon-512@2x.png', 1024)
        for n in os.listdir(I + '/Splash.imageset'):
            if n.endswith('.png'): png(splash(2732, 2732), I + '/Splash.imageset/' + n, 2732, 2732)
