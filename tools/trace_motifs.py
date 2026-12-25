"""Traces the back kanji and cloud motifs from references/back.png into vector contours.
Usage: python tools/trace_motifs.py [preview.png]   (needs pillow + numpy)"""
import json,sys,os
import numpy as np
from PIL import Image,ImageFilter,ImageDraw
root=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..')
src=Image.open(os.path.join(root,'references','back.png')).convert('RGB')
S=5
def contours(m):
    h,w=m.shape; m=np.pad(m,1); segs={}
    def lerp(a,b): return a/(a-b)
    v=m-0.5
    ys,xs=np.nonzero(((v[:-1,:-1]>0).astype(int)+(v[1:,:-1]>0)+(v[:-1,1:]>0)+(v[1:,1:]>0))%4)
    for y,x in zip(ys,xs):
        a,b,c,d=v[y,x],v[y,x+1],v[y+1,x+1],v[y+1,x]
        k=(a>0)|((b>0)<<1)|((c>0)<<2)|((d>0)<<3)
        E={'t':(('h',y,x),(x+lerp(a,b),y)) if (a>0)!=(b>0) else None,'r':(('v',y,x+1),(x+1,y+lerp(b,c))) if (b>0)!=(c>0) else None,
           'b':(('h',y+1,x),(x+lerp(d,c),y+1)) if (d>0)!=(c>0) else None,'l':(('v',y,x),(x,y+lerp(a,d))) if (a>0)!=(d>0) else None}
        T={1:['lt'],2:['tr'],3:['lr'],4:['rb'],5:['lt','rb'],6:['tb'],7:['lb'],8:['bl'],9:['bt'],10:['tr','bl'],11:['br'],12:['rl'],13:['rt'],14:['tl']}[int(k)]
        for s in T: segs.setdefault(E[s[0]][0],[]).append((E[s[0]][1],E[s[1]][0])); 
    out=[]
    while segs:
        k=next(iter(segs)); pts=[]
        while k in segs:
            p,n=segs[k].pop()
            if not segs[k]: del segs[k]
            pts.append(p); k=n
        out.append(np.array(pts,float)-1)
    return out
def rdp(p,e):
    if len(p)<3: return p
    d=p[-1]-p[0]; L=np.hypot(*d)
    q=np.abs(d[0]*(p[:,1]-p[0,1])-d[1]*(p[:,0]-p[0,0]))/L if L>1e-9 else np.hypot(*(p-p[0]).T)
    i=int(q.argmax())
    return np.vstack([rdp(p[:i+1],e)[:-1],rdp(p[i:],e)]) if q[i]>e else p[[0,-1]]
def area(p): x,y=p.T; return .5*abs(np.dot(x,np.roll(y,1))-np.dot(y,np.roll(x,1)))
def trace(roi,poly,th,close,blur=2.2,amin=60,eps=1.1):
    x0,y0,x1,y1=roi
    im=src.crop(roi).resize(((x1-x0)*S,(y1-y0)*S),Image.LANCZOS).convert('L')
    if close: im=im.filter(ImageFilter.MaxFilter(close)).filter(ImageFilter.MinFilter(close))
    im=im.filter(ImageFilter.GaussianBlur(blur))
    a=np.asarray(im,float)
    mask=Image.new('L',im.size,0); ImageDraw.Draw(mask).polygon([((x-x0)*S,(y-y0)*S) for x,y in poly],fill=255)
    m=1/(1+np.exp(-(a-th)/6)); m[np.asarray(mask)==0]=0
    r=[]
    for c in contours(m):
        if area(c)<amin: continue
        k=len(c)//2; c=np.vstack([rdp(c[:k+1],eps)[:-1],rdp(np.vstack([c[k:],c[:1]]),eps)[:-1]])
        r.append(np.round(c/S,2).tolist())
    return r
hem=lambda P:[(40+x/2.6,850+y/2.6) for x,y in P]
slv=lambda P:[(560+(x-600)/3.5,460+y/3.5) for x,y in P]
def box(P): xs,ys=zip(*P); return (int(min(xs))-2,int(min(ys))-2,int(max(xs))+3,int(max(ys))+3)
def motif(P,lo,hi,close=11):
    b=box(P); return dict(w=b[2]-b[0],h=b[3]-b[1],base=trace(b,P,lo,close),light=trace(b,P,hi,5,amin=260))
A=hem([(545,280),(585,190),(650,95),(740,55),(830,60),(960,130),(960,250),(1060,430),(1050,480),(1030,660),(960,640),(850,590),(740,520),(640,460),(540,425),(440,425),(500,330)])
B=hem([(885,300),(1000,255),(1130,255),(1215,130),(1300,110),(1392,150),(1392,300),(1345,440),(1325,590),(1200,570),(1060,560),(1085,400),(1000,390)])
C=slv([(700,420),(690,290),(780,265),(850,280),(900,150),(960,60),(1060,50),(1125,80),(1185,180),(1240,330),(1280,340),(1290,470),(1200,500),(1100,488),(980,495),(900,545),(700,600),(660,560)])
K=[(412,278),(540,278),(540,474),(428,474),(412,430)]
o=dict(kanji=dict(w=133,h=201,base=trace((410,276,543,477),K,88,13,blur=1.8)),cloudA=motif(A,72,138),cloudB=motif(B,72,138),cloudC=motif(C,68,138))
f=os.path.join(root,'src','character','data','motifs.json'); json.dump(o,open(f,'w'),separators=(',',':'))
print({k:(v['w'],v['h'],len(v['base']),len(v.get('light',[]))) for k,v in o.items()},os.path.getsize(f))
if len(sys.argv)>1:
    P=Image.new('RGB',(1700,850),(20,18,24)); x=10
    for k,z in (('kanji',4),('cloudA',2.2),('cloudB',2.2),('cloudC',2.2)):
        v=o[k]; L=Image.new('L',P.size,0)
        def fill(cs):
            acc=np.zeros((P.size[1],P.size[0]),bool)
            for c in cs:
                t=Image.new('1',P.size); ImageDraw.Draw(t).polygon([(x+a*z,10+b*z) for a,b in c],fill=1); acc^=np.asarray(t)
            return Image.fromarray((acc*255).astype('uint8'))
        P.paste((120,112,130),mask=fill(v['base'])); P.paste((185,176,192),mask=fill(v.get('light',[]))); x+=int(v['w']*z)+15
    P.save(sys.argv[1])
