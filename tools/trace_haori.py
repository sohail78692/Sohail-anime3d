"""Unrolls the painted wave bands of the haori (sleeve cuffs, coat hem) from the reference art and traces them.
Each panel is a quad strip in the painting: a cuff or hem line, and a left and right edge running up from it.
Output: src/character/data/haori.json, contours in panel space (x 0..1000 along the cloth, y = millimetres above the edge).
Usage: python tools/trace_haori.py [preview.png]   (needs pillow + numpy)"""
import json,sys,os
import numpy as np
from PIL import Image,ImageDraw,ImageFilter
root=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..')
PX=777. # pixels per metre at the figure
def contours(m):
    m=np.pad(m,1); segs={}; v=m-0.5; L=lambda a,b:a/(a-b)
    k=(v[:-1,:-1]>0).astype(int)+(v[1:,:-1]>0)+(v[:-1,1:]>0)+(v[1:,1:]>0); ys,xs=np.nonzero(k%4)
    T={1:['lt'],2:['tr'],3:['lr'],4:['rb'],5:['lt','rb'],6:['tb'],7:['lb'],8:['bl'],9:['bt'],10:['tr','bl'],11:['br'],12:['rl'],13:['rt'],14:['tl']}
    for y,x in zip(ys,xs):
        a,b,c,d=v[y,x],v[y,x+1],v[y+1,x+1],v[y+1,x]; q=int(a>0)|(int(b>0)<<1)|(int(c>0)<<2)|(int(d>0)<<3)
        E={}
        if (a>0)!=(b>0):E['t']=(('h',y,x),(x+L(a,b),y))
        if (b>0)!=(c>0):E['r']=(('v',y,x+1),(x+1,y+L(b,c)))
        if (d>0)!=(c>0):E['b']=(('h',y+1,x),(x+L(d,c),y+1))
        if (a>0)!=(d>0):E['l']=(('v',y,x),(x,y+L(a,d)))
        for s in T[q]: segs.setdefault(E[s[0]][0],[]).append((E[s[0]][1],E[s[1]][0]))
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
    d=p[-1]-p[0]; l=np.hypot(*d)
    q=np.abs(d[0]*(p[:,1]-p[0,1])-d[1]*(p[:,0]-p[0,0]))/l if l>1e-9 else np.hypot(*(p-p[0]).T)
    i=int(q.argmax()); return np.vstack([rdp(p[:i+1],e)[:-1],rdp(p[i:],e)]) if q[i]>e else p[[0,-1]]
def area(p): x,y=p.T; return .5*abs(np.dot(x,np.roll(y,1))-np.dot(y,np.roll(x,1)))
def along(P,s,byx=False):
    P=np.array(P,float); d=np.abs(np.diff(P[:,0])) if byx else np.hypot(*np.diff(P,axis=0).T); c=np.r_[0,np.cumsum(d)]
    return np.stack([np.interp(s,c/(c[-1] if byx else 1),P[:,k]) for k in (0,1)],-1)
W,H=1000,400  # rectified raster; H covers `high` metres
def rectify(im,edge,left,right,high):
    a=np.asarray(im.filter(ImageFilter.GaussianBlur(.6)).convert('RGB'),float).mean(-1)
    u=(np.arange(W)+.5)/W; t=.012+u*.976
    h=(H-np.arange(H)-.5)/H*high*PX
    b=along(edge,t,True); l=along(left,h)-np.array(left[0]); r=along(right,h)-np.array(right[0])
    P=b[None]+l[:,None]*(1-t)[None,:,None]+r[:,None]*t[None,:,None]
    x,y=P[...,0],P[...,1]; x0,y0=np.floor(x).astype(int).clip(0,1022),np.floor(y).astype(int).clip(0,1534); fx,fy=x-x0,y-y0
    return a[y0,x0]*(1-fx)*(1-fy)+a[y0,x0+1]*fx*(1-fy)+a[y0+1,x0]*(1-fx)*fy+a[y0+1,x0+1]*fx*fy
def blur(a,r): return np.asarray(Image.fromarray(a.astype('uint8')).filter(ImageFilter.GaussianBlur(r)),float)
def full(a): return np.asarray(Image.fromarray(a.astype('uint8')).filter(ImageFilter.MaxFilter(9)),float) # fuller puffs: the tone spreads 4 px
FOOT=(.046,.034) # height (m) at which the band leaves each end of a panel, in the mid and light tones
def taper(m,ends,high,foot):
    """Clouds run out to a brush tip before the ends of the panel; the band itself settles to a fixed height there."""
    x0,x1=ends; T=95; m=m.copy(); base=H-foot/high*H
    for c in range(W):
        d=min(c-x0,x1-1-c)
        if d>=T: continue
        f=np.sqrt(max(0,d)/T); g=max(0,d)/T; g=g*g*(3-2*g); on=np.r_[False,m[:,c]>.5,False]; e=np.flatnonzero(on[1:]!=on[:-1]).reshape(-1,2); col=np.zeros(H)
        for r0,r1 in e:
            if r1>=H-2: continue
            mid=(r0+r1)/2; half=(r1-r0)/2*f
            if half>1: col=np.maximum(col,np.clip(half-abs(np.arange(H)-mid)+.5,0,1))
        top=(e[-1][0] if len(e) and e[-1][1]>=H-2 else base); top=base+(top-base)*g
        m[:,c]=np.maximum(col,np.clip(np.arange(H)-top+.5,0,1))
    return m
def tones(a,high,lo,hi,amin,mask=None,ends=(0,W)):
    out=[]; under=1
    # Light tone: judged against the brightness of its own column, so shading of the folded cloth drops out
    f=blur(a,3.); ref=np.percentile(f[int(H*.7):],75,axis=0); ref=np.convolve(np.pad(ref,60,'edge'),np.hanning(121)/np.hanning(121).sum(),'valid')
    for th,r,am in ((lo,2.5,amin),(hi,3.,amin*1.3)):
        m=1/(1+np.exp(-(blur(full(a),r)-th)/5)) if th==lo else 1/(1+np.exp(-(f/ref-.93)/.035))
        if mask is not None: m=m*mask
        if th==hi: # the flat foot of the band is one tone
            I=Image.fromarray(((m<.5)*255).astype('uint8'))
            for q in range(0,W,3):
                if I.getpixel((q,H-1))!=255: continue
                ImageDraw.floodfill(I,(q,H-1),100); g=np.asarray(I)==100
                if g.sum()<14000: m[g]=1
                I=Image.fromarray(np.where(g,50,np.asarray(I)).astype('uint8'))
            m[-38:]=1
        m=blur(taper(m,ends,high,FOOT[th==hi])*255,1.5)/255
        m=np.minimum(m,under); under=m
        m[-6:]=m[-7:-6] # carry the band down to the edge itself
        c=[rdp(np.vstack([q,q[:1]]),1.1) if len(q)<4 else np.vstack([rdp(q[:len(q)//2+1],1.1)[:-1],rdp(np.vstack([q[len(q)//2:],q[:1]]),1.1)[:-1]]) for q in contours(m) if area(q)>am]
        out.append([[[int(round(x*1000/W)),int(round((H-y)*high*1000/H))] for x,y in q] for q in c])
    # Drawn lines inside the clouds
    pale=blur(a,4)>lo+8; d=blur(a,7)-blur(a,1.6); m=np.where(pale,1/(1+np.exp(-(d-11)/3)),0)
    if mask is not None: m=m*mask
    m[-60:]=0; m[:,:max(ends[0],0)+60]=0; m[:,ends[1]-60:]=0
    line=[rdp(np.vstack([q[:len(q)//2+1]]),1.3).tolist()+rdp(np.vstack([q[len(q)//2:],q[:1]]),1.3).tolist()[1:-1] for q in contours(m) if area(q)>330]
    return dict(high=high,mid=out[0],light=out[1],line=[[[int(round(x*1000/W)),int(round((H-y)*high*1000/H))] for x,y in q] for q in line])
R={n:Image.open(os.path.join(root,'references',n+'.png')).convert('RGB') for n in ('front','left','right','back')}
PANELS=dict(
 # name: view, cuff/hem line, left edge up, right edge up, height (m), thresholds
 sleeveLf=('right',[(630,565),(655,554),(690,549),(755,560),(810,577),(860,610)],[(630,565),(647,485),(672,420),(690,370)],[(860,610),(825,520),(775,425),(745,370)],.225,88,142),
 sleeveLb=('back',[(233,642),(273,630),(314,642),(338,659),(372,673)],[(233,642),(285,539),(330,430)],[(372,673),(386,610),(383,540),(377,430)],.225,76,140),
 sleeveRb=('back',[(570,665),(620,636),(679,606),(732,612),(782,624)],[(570,665),(576,592),(586,520),(592,430)],[(782,624),(738,533),(690,430)],.225,76,140),
 sleeveRl=('left',[(175,607),(215,590),(290,587),(350,602),(390,625),(411,660)],[(175,607),(225,510),(280,425),(300,380)],[(411,660),(410,580),(398,500),(385,400)],.225,92,146),
 hemB=('back',[(205,1016),(225,1015),(290,1022),(360,1070),(410,1105),(441,1116)],[(205,1016),(280,900),(340,810),(370,770)],[(441,1116),(434,1085),(482,960),(545,830)],.29,76,140),
 hemC=('back',[(434,1084),(450,1075),(500,1073),(550,1090)],[(434,1084),(482,960),(545,830),(560,790)],[(550,1090),(562,980),(577,880),(580,800)],.29,76,140),
 hemA=('back',[(53,1019),(70,1010),(100,1008),(140,1020),(170,1035),(198,1046)],[(53,1019),(140,910),(250,815),(310,760)],[(198,1046),(205,1010),(240,960),(280,895),(340,800)],.185,76,140),
 hemE=('left',[(90,975),(120,1005),(174,1042)],[(90,975),(130,915),(200,840),(240,790)],[(174,1042),(180,985),(205,920),(250,880),(300,820)],.19,86,140),
)
out={}; sheet=[]
for k,(v,e,l,r,high,lo,hi) in PANELS.items():
    a=rectify(R[v],e,l,r,high); s=np.convolve(np.pad(a[-46],60,'edge'),np.hanning(121)/np.hanning(121).sum(),'valid'); q=np.linspace(0,1,45)[:,None]; a[-45:]=a[-46]*(1-np.minimum(1,q*2.5))+s*np.minimum(1,q*2.5); m=np.ones((H,W)); 
    m[:int(H*.02)]=0
    ends=dict(sleeveRl=(150,W),sleeveLf=(0,870),sleeveRb=(0,905),sleeveLb=(60,W),hemB=(105,W),hemC=(45,W),hemA=(110,W),hemE=(90,930)).get(k,(0,W)) # outside: rim light down the silhouette
    d=tones(a,high,lo,hi,500,m,ends)
    out[k]=dict(high=high,mid=d['mid'],light=d['light'],line=d['line']); sheet.append((k,a,d))
if __name__=='__main__':
    f=os.path.join(root,'src','character','data','haori.json'); json.dump(out,open(f,'w'),separators=(',',':'))
    print(os.path.getsize(f),{k:sum(len(c) for q in d.values() if type(q) is list for c in q) for k,d in out.items()})
    if len(sys.argv)>1:
        S=Image.new('RGB',(1640,len(sheet)*260),(60,0,0))
        for i,(k,a,d) in enumerate(sheet):
            S.paste(Image.fromarray(a.astype('uint8')).resize((800,250)),(0,i*260)); q=Image.new('RGB',(1000,400),(27,24,30))
            for t,c in (('mid',(142,125,142)),('light',(180,164,176)),('line',(96,84,100)),('deep',(6,5,8)),('lit',(60,54,66))):
                if t not in d: continue
                acc=np.zeros((400,1000),bool)
                for p in d[t]:
                    z=Image.new('1',(1000,400)); ImageDraw.Draw(z).polygon([(x,400-y*.4/d['high']) for x,y in p],fill=1); acc^=np.asarray(z)
                q.paste(c,mask=Image.fromarray((acc*255).astype('uint8')))
            S.paste(q.resize((800,250)),(820,i*260)); ImageDraw.Draw(S).text((5,i*260+5),k,fill=(255,255,0))
        S.save(sys.argv[1])
