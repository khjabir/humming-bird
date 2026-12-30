"""Cut the Anek fonts (EkType, OFL) down to what the studio's Malayalam, Hindi and Tamil screens need.
Usage: python3 tools/lang/fonts.py path/to/EkType-Anek"""
import sys, glob, os, io
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset
KEEP = 'abvm abvs akhn blwf blwm blws calt ccmp cjct dist half haln init kern liga locl mark mkmk nukt pref pres pstf psts rclt rkrf rlig rphf vatu'.split()
out = os.path.join(os.path.dirname(__file__), '../../public/fonts')
B = {'Malayalam': ('ml', (0xD00, 0xD7F)), 'Devanagari': ('hi', (0x900, 0x97F)), 'Tamil': ('ta', (0xB80, 0xBFF))}
for name, (code, (a, b)) in B.items():
    f = TTFont(glob.glob(glob.escape(sys.argv[1]) + f'/fonts/Anek{name}/variable/*.ttf')[0])
    f = instancer.instantiateVariableFont(f, {'wdth': 100, 'wght': (400, 800)})
    held = io.BytesIO(); f.save(held); held.seek(0); f = TTFont(held)
    o = subset.Options(); o.layout_features = [x for x in KEEP]; o.flavor = 'woff2'; o.hinting = False; o.name_IDs = [0, 1, 2, 13, 14]
    s = subset.Subsetter(o); s.populate(unicodes=[*range(a, b + 1), 0x964, 0x965, 0x200C, 0x200D, 0x25CC]); s.subset(f)
    f.flavor = 'woff2'; p = f'{out}/anek-{code}.woff2'; f.save(p); print(p, os.path.getsize(p))
