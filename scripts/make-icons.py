# Regenerates all icons + splash art (Windows + Android). Run: python3 scripts/make-icons.py   (needs Pillow)
import os
from PIL import Image, ImageDraw, ImageFont
BG=(10,13,16); T1=(63,224,197); T2=(31,184,160)
ROOT=os.path.join(os.path.dirname(__file__),'..')
RES=os.path.join(ROOT,'android-res','res')
def glyph(size, scale=1.0, bg=True):
    S=size*4; im=Image.new('RGBA',(S,S),BG+(255,) if bg else (0,0,0,0)); d=ImageDraw.Draw(im)
    c=S/2; r=S*0.36*scale
    def dia(rad,w,col): d.polygon([(c,c-rad),(c+rad,c),(c,c+rad),(c-rad,c)],outline=col,width=int(w))
    dia(r,S*0.045*scale,T1)
    dia(r*0.62,S*0.03*scale,T2)
    k=r*0.26; d.polygon([(c,c-k),(c+k,c),(c,c+k),(c-k,c)],fill=T1)
    return im.resize((size,size),Image.LANCZOS)
def save(im,path):
    os.makedirs(os.path.dirname(path),exist_ok=True); im.save(path)
# Windows / master
save(glyph(1024).convert('RGB'),os.path.join(ROOT,'build','icon-1024.png'))
save(glyph(512).convert('RGB'),os.path.join(ROOT,'build','icon.png'))
# Android launcher icons
for d,px in {'mdpi':48,'hdpi':72,'xhdpi':96,'xxhdpi':144,'xxxhdpi':192}.items():
    base=glyph(px).convert('RGB')
    save(base,f'{RES}/mipmap-{d}/ic_launcher.png')
    m=Image.new('L',(px,px),0); ImageDraw.Draw(m).ellipse((0,0,px-1,px-1),fill=255)
    r=Image.new('RGBA',(px,px),(0,0,0,0)); r.paste(base,(0,0),m); save(r,f'{RES}/mipmap-{d}/ic_launcher_round.png')
for d,px in {'mdpi':108,'hdpi':162,'xhdpi':216,'xxhdpi':324,'xxxhdpi':432}.items():
    save(glyph(px,scale=0.78,bg=False),f'{RES}/mipmap-{d}/ic_launcher_foreground.png')
os.makedirs(f'{RES}/values',exist_ok=True)
open(f'{RES}/values/ic_launcher_background.xml','w').write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0A0D10</color>\n</resources>\n')
# Splash: dark bg, glyph, name, version
def font(sz,bold=True):
    for p in ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf']:
        if os.path.exists(p): return ImageFont.truetype(p,sz)
    return ImageFont.load_default()
def splash(w,h):
    im=Image.new('RGB',(w,h),BG); u=min(w,h)
    g=glyph(int(u*0.30),bg=False); im.paste(g,((w-g.width)//2,int(h*0.5-g.height*0.75)),g)
    d=ImageDraw.Draw(im)
    for txt,sz,col,dy in [('ALPHA SCANNER',int(u*0.055),(230,238,242),0.60),('Scanner_4.3.3',int(u*0.032),(127,146,157),0.66)]:
        f=font(sz); tw=d.textlength(txt,font=f); d.text(((w-tw)/2,h*dy),txt,font=f,fill=col)
    return im
sizes={'drawable':(480,320)}
for dens,(pw,ph) in {'mdpi':(320,480),'hdpi':(480,800),'xhdpi':(720,1280),'xxhdpi':(960,1600),'xxxhdpi':(1280,1920)}.items():
    save(splash(pw,ph),f'{RES}/drawable-port-{dens}/splash.png'); save(splash(ph,pw),f'{RES}/drawable-land-{dens}/splash.png')
save(splash(480,480),f'{RES}/drawable/splash.png')
print('icons + splash written')
