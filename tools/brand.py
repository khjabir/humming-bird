"""Draws the Humming Bird logo and exports every size the website and the apps need.
Usage: python3 tools/brand.py      Needs rsvg-convert, fonttools and brotli."""
import math, os, subprocess, tempfile
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'public/brand')
DAY = dict(body=('#06B08A', '#00655A'), throat=('#FF3B6B', '#C4087E'), wing=('#00B39A', '#1E7BEA', '#7A2BE0'), eye='#FFFFFF')
NIGHT = dict(body=('#2BE0B8', '#12A48F'), throat=('#FF6A90', '#F23CA8'), wing=('#2CE5C8', '#5AA5FF', '#A678FF'), eye='#FFFFFF')
# The mark: w wing, f far wing, t tail, b body, h throat. FULL is the logo; SMALL has fewer feathers and wider gaps, for 16 to 40 pixels.
FULL = dict(w=['M334.5 240.6C311.4 188.3 274.9 147.8 236.4 106.5C214.3 82.8 192.6 58.6 164.2 42.3C139.6 28.2 112 21.2 84.2 16.8C82.5 16.5 81 18 81.6 19.7C92.4 53.4 108.7 77.2 138 97.6C148.4 104.8 159.5 111 170.4 117.5C190.4 129.4 210.4 141.4 229.9 154.3C267.2 179.2 302.5 207.8 331 242.7C332.5 244.6 335.5 242.8 334.5 240.6Z', 'M309.5 228.2C270.5 186.7 222.2 156 173.6 127C150.7 113.3 127.9 98.6 102 91.2C80.5 85.1 58.2 84.8 36 86.7C34.3 86.8 33.5 88.7 34.4 90.2C62.4 135.2 91.9 146.9 140.5 161.7C159.9 167.6 179.2 173.5 198.4 180C236.5 193.1 273.4 209 307.5 230.6C309 231.6 310.8 229.6 309.5 228.2Z', 'M303.8 236C257.5 206.6 206 188.6 153.9 172.6C135.8 167 117.4 160 98.2 159C78.6 158 59.7 163.5 41.1 169C39.4 169.5 39.1 171.7 40.4 172.9C53.3 185.3 68 196 84.6 202.9C107.1 212.3 131.2 213.9 155.2 215.4C169.6 216.3 183.9 217.3 198.3 218.7C233.6 221.9 268.8 227.4 302.4 238.8C304.1 239.4 305.4 237 303.8 236Z', 'M308 247.6C263.5 231.4 216.4 226.2 169.4 222.9C156.6 222 140.9 219.7 128.3 221.9C113.9 224.4 101.6 232.7 88.6 238.7C86.9 239.5 87 241.9 88.7 242.8C108.9 252.8 129.5 263.7 152 267.7C179.8 272.6 206.8 264.4 233.9 259C258.2 254.1 282.7 250.3 307.6 250.8C309.4 250.8 309.7 248.3 308 247.6Z'],
    f=['M271.3 135C284.4 149.8 297.2 165.1 308.5 181.4C309.7 183.3 312.6 182.8 313.2 180.7C318.9 160.7 331.8 142.8 353 137.8C354.5 137.5 355.5 135.9 355.2 134.3C342.9 73.3 307.9 18.3 259.9 -20.9C258.2 -22.3 255.6 -21.3 255.4 -19.2C248.8 31.8 252.8 85 270.4 133.5C270.6 134 270.9 134.5 271.3 135Z'],
    t=['M203.2 370.6C217.6 354.7 231.4 338.3 244.4 321.3C245.4 320 244.4 318.3 242.9 318.2C176.5 313.7 111.9 343.3 66.8 391C65.6 392.2 66.3 394.2 68 394.3C113.5 397.1 160 390.2 201.8 371.6C202.4 371.4 202.8 371 203.2 370.6Z', 'M180.4 400.2C170.1 399.5 159.7 402.3 150.3 406.3C118.5 419.7 93 448.4 78.3 479.1C77.3 481.2 79.2 483.4 81.4 482.9C119.4 474.4 176.5 446.7 183.1 403.6C183.3 401.9 182.1 400.4 180.4 400.2Z', 'M268.4 375.1C252.3 381.3 235.7 386.1 218.9 390C218.2 390.1 217.5 390.5 217 391C185.6 422 166.6 462.9 158.7 506C158.4 507.6 160.2 508.7 161.5 507.9C208.6 479.2 255 431.3 270.9 377.4C271.3 375.9 269.9 374.5 268.4 375.1Z'],
    b='M334.1 218.1C339.4 210.5 346.1 203.9 353.8 198.7C383.4 178.6 419.3 184.7 452.6 177.6C473.1 173.2 492.6 163.4 511.1 153.9C512.9 153 511.9 150.3 510 150.8C484 158.2 457.5 163.7 430.7 166.9C425.6 167.5 417 169.1 412.2 168.5C406.1 167.7 403.9 160.7 400.2 156.6C397.6 153.6 394.4 151.1 391 149C382.9 144.1 373.3 142.2 363.9 142.8C334.8 144.8 321.8 166.4 317 192.8C316.9 193.5 317 194.3 317.4 194.9C322.2 202.4 326.6 210 330.7 217.8C331.4 219.1 333.2 219.3 334.1 218.1ZM342.6 314.8C331.8 298.5 325.1 279.5 323.7 260C323.7 258.9 322.7 258 321.5 258C312.6 257.9 303.8 257 294.8 257.4C293.9 257.4 293.1 257.9 292.7 258.7C268.7 304.9 235 346.2 199.7 384.1C198.5 385.4 199.8 387.3 201.5 387C252 377.3 309 359 342.6 317.6C343.2 316.8 343.2 315.6 342.6 314.8Z',
    h='M349.1 308.7C355.8 298.9 361 287.6 364 276.1C369.1 256.3 369.4 230.6 382.1 213.9C389.3 204.4 400.2 197.9 410.8 193.1C412.5 192.3 412.1 189.8 410.3 189.7C381.5 187.8 351.1 200.1 336.1 225.7C335.7 226.5 335.6 227.5 336 228.3C339.9 236.6 341.6 243.1 335.2 250.8C333.8 252.5 332.5 254.1 330.6 255.3C329.9 255.8 329.4 256.6 329.4 257.5C330.4 275.7 336.3 293.2 345.7 308.7C346.5 310 348.3 309.9 349.1 308.7Z')
SMALL = dict(w=['M335.1 241.9C311.9 188.9 275.2 148.1 236.2 106.3C214.2 82.7 192.6 58.6 164.2 42.3C139.5 28.2 112 21.2 84.2 16.8C82.5 16.5 81 18 81.5 19.7C89.4 44.4 99.6 68.6 117.7 87.7C132.6 103.3 151 113.5 169.6 123.8C180.9 130.1 192.1 136.4 203.3 143C250.6 170.6 295.4 202.4 331.5 244C333.1 245.8 336 244.1 335.1 241.9Z', 'M29.6 108C54.8 147.1 81.1 173.2 127.3 185.2C136.7 187.7 146.4 189.3 156 191.1C167.7 193.2 179.4 195.5 191 197.9C230.2 206.1 268.6 217.1 304.8 234.5C306.4 235.3 307.7 233.1 306.4 231.8C267.3 192.9 220.6 163.8 172.7 137C149.6 124.1 126.4 110.5 100.4 104.5C77.5 99.1 54.2 100.5 31.2 104.4C29.5 104.7 28.7 106.6 29.6 108Z', 'M305.2 245.9C261.5 223.8 214.1 212.3 166.3 203.2C148.4 199.8 130.2 195.4 111.8 197.1C92.8 198.9 75.2 207 58 214.8C56.4 215.5 56.2 217.7 57.6 218.7C77.8 233.5 98.8 248.5 122.8 256.6C160 269.1 193.8 259 231 253.4C255.3 249.8 279.8 247.5 304.5 248.9C306.2 249 306.7 246.6 305.2 245.9Z'],
    f=['M268.4 126.4C282 141.6 295.2 157.2 307.3 173.7C308.6 175.5 311.3 175 312 173C318.9 154.4 332.5 139 352.3 134.4C353.9 134 354.8 132.5 354.5 130.9C341.6 71.3 307 17.5 259.9 -20.9C258.2 -22.3 255.6 -21.3 255.4 -19.2C249.2 28.7 252.2 78.7 267.4 124.7C267.6 125.4 267.9 125.9 268.4 126.4Z'],
    t=['M190.7 379C208.9 359.6 226.4 339.4 242.5 318.1C243.4 316.9 242.5 315.2 241 315.1C174.4 311 108.8 341.5 63.8 389.7C61.3 392.5 63.1 397 66.9 397.2C108.3 399.8 150.1 394.6 189 380.1C189.7 379.9 190.2 379.5 190.7 379Z', 'M270.8 377.9C250.9 385.7 230.2 391.4 209.3 395.6C208.6 395.8 207.9 396.1 207.4 396.7C179.5 427.1 163 466 155.6 506.3C154.9 510.1 159.1 512.9 162.4 510.9C210.5 481.3 255.8 435.2 273.1 380.4C273.6 378.9 272.2 377.4 270.8 377.9Z'],
    b='M334.8 211.9C341.2 203.9 349.3 197.3 358.2 192.3C389.4 174.8 421.2 183 454.3 176.8C473.1 173.3 494.2 162.6 511.2 153.9C513 153 511.8 150.3 509.9 150.9C484 158.2 457.7 163.7 431 166.9C425.9 167.5 417.3 169.1 412.3 168.5C406.2 167.8 404.2 161.2 400.6 157.1C398 154 394.9 151.4 391.5 149.3C383.5 144.3 374.1 142.3 364.7 142.8C337.6 144.2 323.8 162.7 318.1 187.6C317.9 188.5 318.1 189.4 318.6 190.1C323.1 197.1 327.4 204.3 331.4 211.6C332.1 212.9 333.9 213 334.8 211.9ZM340.6 317.3C338.4 314.7 336.7 311.3 335.1 308.3C327.3 294.2 322.3 278.7 320.8 262.6C320.7 261.5 319.8 260.5 318.7 260.4C310.7 259.4 302.6 258.7 294.5 258.5C293.5 258.5 292.5 258.9 292.1 259.8C267.7 305.5 234.9 346.3 199.7 384.1C198.5 385.4 199.8 387.3 201.5 387C251.7 377.3 306 360 340.5 320.1C341.2 319.3 341.3 318.1 340.6 317.3Z',
    h='M349 308.8C355.8 299 361 287.6 364 276C369.2 255.9 369.2 231.3 382 214C389.1 204.5 400.3 197.9 410.9 193C412.5 192.3 412.1 189.8 410.3 189.7C382.9 187.9 354 198.9 338.4 222.2C337.8 223 337.8 224 338.2 224.9C340.1 228.6 342.2 232.4 343.1 236.4C345.3 245.8 340.2 255.8 331.2 259.4C330.2 259.8 329.7 260.9 329.8 261.9C331.3 278.5 337 294.4 345.6 308.6C346.4 309.9 348.2 310.1 349 308.8Z')
def ramp(i, a, b, c): return f'<linearGradient id="{i}" gradientUnits="userSpaceOnUse" x1="{a[0]}" y1="{a[1]}" x2="{b[0]}" y2="{b[1]}">' + ''.join(f'<stop offset="{o}" stop-color="{k}"/>' for o, k in zip((0, .45, 1) if len(c) > 2 else (0, 1), c)) + '</linearGradient>'
def bird(rx=116, size=512, pad=0, bg=None, small=False, mono=None, **k):
    """pad: share of the square left empty around the bird. small: the simpler drawing. mono: one flat colour."""
    q = {**DAY, **k}; S = SMALL if small else FULL; w = q['wing']; sc = (1 - pad) * .955
    s = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="{size}" height="{size}" fill="none">'
    if bg: s += f'<rect width="512" height="512" rx="{rx}" fill="{bg}"/>'
    if not mono: s += '<defs>' + ramp('w', (330, 250), (60, 40), w) + ramp('f', (350, 215), (240, -10), w[:2]) + ramp('t', (270, 340), (90, 470), w[1:]) + ramp('b', (420, 150), (210, 380), q['body']) + ramp('h', (410, 185), (345, 305), q['throat']) + '</defs>'
    p = lambda l, g: ''.join(f'<path d="{d}" fill="{mono or f"url(#{g})"}"/>' for d in l)
    s += f'<g transform="translate({256 - 285 * sc:.1f} {256 - 243 * sc:.1f}) scale({sc:.3f})">' + p(S['f'], 'f') + p(S['t'], 't') + p([S['b']], 'b') + p([S['h']], 'h') + p(S['w'], 'w') + f'<circle cx="368" cy="176" r="{12 if small else 8}" fill="{(bg or "#fff") if mono else q["eye"]}"/>'
    return s + '</g></svg>'

def splash(W, H):
    s = min(W, H) * .5; return f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}"><rect width="{W}" height="{H}" fill="#FFC629"/><g transform="translate({(W - s) / 2} {(H - s) / 2}) scale({s / 512})" fill="none">{inner(bird())}</g></svg>'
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
    write('mark.svg', bird()); write('mark-night.svg', bird(**NIGHT)); write('icon.svg', bird(bg=Y, pad=.17)); write('favicon.svg', bird(bg=Y, pad=.07, small=True))
    for n in (192, 512): png(bird(bg=Y, pad=.17), f'icon-{n}.png', n)
    png(bird(bg=Y, pad=.36, rx=0), 'maskable-512.png', 512); png(bird(bg=Y, pad=.2, rx=0), 'apple-touch-icon.png', 180); png(bird(bg=Y, pad=.07, small=True), 'favicon-32.png', 32)
    f = instantiateVariableFont(TTFont(os.path.join(ROOT, 'public/fonts/anek-latin.woff2')), {'wght': 800, 'wdth': 125}); d, w = words('Humming Bird', 150, f)
    for name, col, ink in (('logo', {}, '#06332E'), ('logo-night', NIGHT, '#FFF8E6')):
        write(name + '.svg', f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {334 + w:.0f} 300" fill="none"><g transform="translate(10 14) scale(.53)">{inner(bird(**col))}</g><path transform="translate(310 200)" d="{d}" fill="{ink}"/></svg>')
    # app stores and native projects
    A = os.path.join(ROOT, 'android/app/src/main/res'); I = os.path.join(ROOT, 'ios/App/App/Assets.xcassets')
    if os.path.isdir(A):
        for dpi, k in dict(mdpi=1, hdpi=1.5, xhdpi=2, xxhdpi=3, xxxhdpi=4).items():
            d = f'{A}/mipmap-{dpi}/'; png(bird(bg=Y, pad=.17), d + 'ic_launcher.png', int(48 * k)); png(bird(bg=Y, pad=.33, rx=256), d + 'ic_launcher_round.png', int(48 * k)); png(bird(pad=.5), d + 'ic_launcher_foreground.png', int(108 * k))
        for dp, _, fs in os.walk(A):
            for n in fs:
                if n == 'splash.png':
                    q = os.path.join(dp, n); out = subprocess.run(['identify', '-format', '%w %h', q], capture_output=True, text=True).stdout.split(); W, H = map(int, out); png(splash(W, H), q, H, W)
    if os.path.isdir(I):
        png(bird(bg=Y, pad=.2, rx=0), I + '/AppIcon.appiconset/AppIcon-512@2x.png', 1024)
        for n in os.listdir(I + '/Splash.imageset'):
            if n.endswith('.png'): png(splash(2732, 2732), I + '/Splash.imageset/' + n, 2732, 2732)
