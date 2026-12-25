"""Cuts the painted scenery of the reference views into one RGBA atlas: clouds, pagodas, blossom, moon, ink ring, rocks, railing.
The figure is masked or filled in, every piece gets a soft matte with the old sky removed from its edge.
Output: src/scene/data/scenery.webp + scenery.json (rectangles).   python tools/cut_scenery.py [sheet.png]   (pillow + numpy)"""
import json,sys,os
import numpy as np
from PIL import Image,ImageFilter,ImageDraw
root=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..')
SRC={n:np.asarray(Image.open(os.path.join(root,'references',n+'.png')).convert('RGB'),float) for n in ('front','left','right','back')}
def gauss(a,r):
    if r<=0: return a
    n=int(r*3)+1; k=np.exp(-.5*(np.arange(-n,n+1)/r)**2); k/=k.sum()
    p=np.pad(a,((n,n),(0,0)),mode='edge'); b=sum(w*p[i:i+a.shape[0]] for i,w in enumerate(k))
    p=np.pad(b,((0,0),(n,n)),mode='edge'); return sum(w*p[:,i:i+a.shape[1]] for i,w in enumerate(k))
def inpaint(im,hole,rs=(2,4,8,16,32,64,128)):
    out=im.copy(); known=1-hole
    for c in range(3):
        f=im[...,c]*known; res=np.zeros_like(f); done=np.zeros(f.shape,bool)
        for r in rs:
            a=gauss(f,r); b=gauss(known,r); ok=(b>.05)&~done; res[ok]=a[ok]/b[ok]; done|=ok
        out[...,c]=np.where(hole>0,gauss(res,2),im[...,c])
    return out
sm=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
lum=lambda a:a@np.array([.3,.55,.15])
CH=lambda *p:list(zip(p[::2],p[1::2]))
OUT={}
def grab(n,poly,hole=(),pad=2):
    xs,ys=zip(*poly); x0,y0,x1,y1=max(0,int(min(xs))-pad),max(0,int(min(ys))-pad),min(1024,int(max(xs))+pad),min(1536,int(max(ys))+pad); im=SRC[n][y0:y1,x0:x1].copy()
    if hole:
        g=Image.new('L',(x1-x0,y1-y0),0); d=ImageDraw.Draw(g)
        for q in hole: d.polygon([(x-x0,y-y0) for x,y in q],fill=1)
        im=inpaint(im,np.asarray(g,float))
    return x0,y0,x1,y1,im
def poly(shape,p,x0,y0,feather=0):
    """Feathered inwards; edges lying on the picture border stay solid."""
    P=80; ext=[]
    for x,y in p: ext.append((x-x0+P+(-P if x<=0 else P if x>=1024 else 0),y-y0+P+(-P if y<=0 else 0)))
    m=Image.new('L',(shape[1]+2*P,shape[0]+2*P),0); ImageDraw.Draw(m).polygon(ext,fill=255); a=np.asarray(m,float)/255
    if feather: a=sm(.5,1,gauss(a,feather))
    return a[P:-P,P:-P]
def put(name,x0,y0,im,a,axis=None):
    rgb=np.where(a[...,None]>.004,im,0); h=(a<=.02).astype(float); rgb=inpaint(im,h,(2,5,12)) if h.mean()<.995 else im
    OUT[name]=dict(x=x0,y=y0,im=np.dstack([np.clip(rgb,0,255),np.clip(a,0,1)*255]).round().astype('uint8'))
    if axis is not None: OUT[name]['axis']=axis-x0
def unmix(im,sky,a): a=np.maximum(a,.12)[...,None]; return np.clip((im-(1-a)*sky)/a,0,255)
def cloud(name,n,p,lo=4,hi=19,feather=9,hole=()):
    x0,y0,x1,y1,im=grab(n,p,hole); m=poly(im.shape,p,x0,y0,feather); inner=poly(im.shape,p,x0,y0); H,W=inner.shape
    l=gauss(lum(im),1); far=np.where(inner>0,l,l[inner>0].max()); q=Image.fromarray(far.astype('float32'),'F')
    lo8=np.pad(far,36,mode='reflect' if min(far.shape)>40 else 'edge'); lo8=np.asarray(Image.fromarray(np.clip(lo8,0,255).astype('uint8')).filter(ImageFilter.MinFilter(53)),float); fl=gauss(lo8,20)[36:-36,36:-36]
    sky=np.stack([fl*r for r in np.median(im[(inner>0)&(l<np.percentile(l[inner>0],20))],0)/max(1,np.percentile(l[inner>0],10))],-1)
    a=sm(lo,hi,gauss(lum(im),.6)-fl); put(name,x0,y0,unmix(im,sky,a),a*m)
def clean(at,meta):
    """Finishing touches on the packed atlas (uint8, in place): no moon or sky left between petals, soft feet under the pagodas."""
    blur=lambda m,r: np.asarray(Image.fromarray((m*255).astype('uint8')).filter(ImageFilter.GaussianBlur(r)),float)/255
    for n in ('bbl','bbl2','bbr','bbr2','lbl2','rbl2','rbr','rbr2','fbl'):
        u,v,w,h=meta[n][:4]; c=at[v-3:v+h+3,u-3:u+w+3]; f=c[...,:3].astype(float); mx=f.max(-1); pink=(f[...,0]-f[...,1])/(mx+20)
        bad=((mx>150)&(pink<.17))|((pink<.12)&(mx>38)&(f[...,2]>f[...,0]*1.12))
        near=np.asarray(Image.fromarray((bad*255).astype('uint8')).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(5)),float)/255   # drop single pixels, take the fringe too
        c[...,3]=(c[...,3]*(1-blur(near,.8))).astype('uint8')
    for n,px in (('ptall',70),('pwide',70),('pdark',80)):
        u,v,w,h=meta[n][:4]; k=np.clip((v+h-np.arange(v+h-px,v+h+3))/px,0,1); k=k*k*(3-2*k); at[v+h-px:v+h+3,u-3:u+w+3,3]=(at[v+h-px:v+h+3,u-3:u+w+3,3]*k[:,None]).astype('uint8')
def mend(at,meta):
    """Close the pinholes the bright moon left in the blossom, and let the two halves of a cut bough run out softly."""
    f=lambda m,F,r: np.asarray(Image.fromarray(m.astype('uint8')).filter(F(r)),float)
    for n in ('lbl2',):
        u,v,w,h=meta[n][:4]; c=at[v:v+h,u:u+w]; a=c[...,3].astype(float); solid=(a>110)*255.
        pad=np.pad(solid,12,mode='edge'); shut=f(f(pad,ImageFilter.MaxFilter,13),ImageFilter.MinFilter,13)[12:-12,12:-12]
        hole=(shut>128)&(a<250); wt=(a>200)*255.; k=f(wt,ImageFilter.GaussianBlur,4)+1e-3
        fill=np.stack([f(c[...,i]*(a>200),ImageFilter.GaussianBlur,4)*255/k for i in range(3)],-1)*.86; t=(a/255)[...,None]
        c[...,:3]=np.where(hole[...,None],np.clip(c[...,:3]*t+fill*(1-t),0,255),c[...,:3]).astype('uint8'); c[...,3]=np.where(hole,np.maximum(a,f(shut,ImageFilter.GaussianBlur,.8)),a).astype('uint8')
    for n,px,top in (('lbl2',16,1),):
        u,v,w,h=meta[n][:4]; k=np.linspace(0,1,px+3) if top else np.linspace(1,0,px+3); s=slice(v-3,v+px) if top else slice(v+h-px,v+h+3); at[s,u-3:u+w+3,3]=(at[s,u-3:u+w+3,3]*k[:,None]).astype('uint8')
    u,v,w,h=meta['bwisp'][:4]; k=np.clip((u+w-4-np.arange(u-3,u+w+3))/70,0,1); at[v-3:v+h+3,u-3:u+w+3,3]=(at[v-3:v+h+3,u-3:u+w+3,3]*k*k*(3-2*k)).astype('uint8')   # the figure cuts this cloud
def mass(name,n,p,feather=16,hole=(),key=False):
    x0,y0,x1,y1,im=grab(n,p,hole)
    if not key and name!='brock':   # loose petals would show up again and again
        pk=(im[...,0]-im[...,1])/(im.max(-1)+20)>.17; im=inpaint(im,np.asarray(Image.fromarray((pk*255).astype('uint8')).filter(ImageFilter.MaxFilter(9)),float)/255)
    a=poly(im.shape,p,x0,y0,feather)
    if key:   # drop the sky between the shapes: it is known along the free part of the outline
        inner=poly(im.shape,p,x0,y0); e=np.asarray(Image.fromarray((inner*255).astype('uint8')).filter(ImageFilter.MinFilter(17)),float)/255
        yy=np.mgrid[0:im.shape[0],0:im.shape[1]][0]+y0; rim=(inner>0)&(e==0)&(yy<key)
        if x0==0: rim[:,:12]=False
        if x1==1024: rim[:,-12:]=False
        col=np.median(im[rim],0); rows=np.arange(im.shape[0]); sky=np.zeros_like(im)
        for c in range(3): f=np.polyfit(yy[rim],im[...,c][rim],1); sky[...,c]=np.polyval(f,np.minimum(yy,key))
        d=np.abs(im-sky).max(-1); k=sm(7,24,gauss(d,.7)); im=unmix(im,sky,k); a=a*k
    put(name,x0,y0,im,a)
def blossom(name,n,p,lo=7,hi=34,moon=None,wood=(),pink=None,over=None):
    x0,y0,x1,y1,im=grab(n,p); m=poly(im.shape,p,x0,y0,1.5); l=lum(im)
    if moon:   # petals in front of the moon are keyed by colour instead of brightness
        pk=(im[...,0]-im[...,1])/(im.max(-1)+20); yy,xx=np.mgrid[0:im.shape[0],0:im.shape[1]]; q=sm(moon[2]+75,moon[2]+45,np.hypot(xx+x0-moon[0],yy+y0-moon[1]))
        near=np.asarray(Image.fromarray((np.clip(pk*4,0,1)*255).astype('uint8')).filter(ImageFilter.MaxFilter(3)),float)/255
        big=Image.fromarray(((gauss(pk,.5)>.125)*255).astype('uint8')).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.MinFilter(9)); k1=np.maximum(sm(.25,.75,gauss(np.asarray(big,float)/255,.7)),sm(150,95,l)*(q>.5)*near)
    sky=np.percentile(im[m>.5],6,axis=0)*np.ones(3); a=sm(lo,hi,l-lum(sky))
    if moon: a=a*(1-q)+k1*q
    if pink: a=a*np.maximum(sm(pink,pink+.08,gauss((im[...,0]-im[...,1])/(im.max(-1)+20),.5)),k1*q if moon else 0)
    if wood:   # dark wood on dark sky has to be named
        g=Image.new('L',(im.shape[1]*3,im.shape[0]*3),0); d=ImageDraw.Draw(g)
        for w,pts in wood:
            t=[((x-x0)*3,(y-y0)*3) for x,y in pts]; d.line(t,fill=255,width=int(w*3),joint='curve')
        a=np.maximum(a,np.asarray(g.resize((im.shape[1],im.shape[0]),Image.BOX),float)/255*.95)
    if over:   # petals lying over the ring
        xx=np.arange(im.shape[1])[None,:]+x0; o=(xx>over[0])&(xx<over[1]); a=np.where(o,sm(.14,.21,gauss((im[...,0]-im[...,1])/(im.max(-1)+20),.4)),a); sky=np.where(o[...,None],im,sky)
    a*=m; put(name,x0,y0,unmix(im,sky*(1-(q if moon else 0)[...,None]) + (235*q[...,None] if moon else 0) if moon else np.broadcast_to(sky,im.shape),a),a)
def pagoda(name,n,p,axis):
    x0,y0,x1,y1,im=grab(n,p,(),0); S=4; g=Image.new('L',(im.shape[1]*S,im.shape[0]*S),0); ImageDraw.Draw(g).polygon([((x-x0)*S,(y-y0)*S) for x,y in p],fill=255)
    a=gauss(np.pad(np.asarray(g.resize((im.shape[1],im.shape[0]),Image.BOX),float)/255,3,mode='edge'),.55)[3:-3,3:-3]; put(name,x0,y0,im,a,axis)
def ring():
    """The figure hides parts of the ring: unroll it, fill the gaps from its visible parts, roll it up again."""
    im=SRC['front']; cx,cy=481.,330.; N=1440; T=np.linspace(-np.pi,np.pi,N,endpoint=False); R=np.arange(240,390,.5)
    X=np.clip(cx+np.cos(T)[:,None]*R,0,1022); Y=np.clip(cy+np.sin(T)[:,None]*R,0,1534); a=X.astype(int); b=Y.astype(int); fx=(X-a)[...,None]; fy=(Y-b)[...,None]
    P=im[b,a]*(1-fx)*(1-fy)+im[b,a+1]*fx*(1-fy)+im[b+1,a]*(1-fx)*fy+im[b+1,a+1]*fx*fy
    kx=[-110,0,90,200,320,480,600,720,900,1110,1330,1440,1530]; kr=[293,307,303,288,268,281,300,311,297,287,293,307,303]
    mid=np.convolve(np.interp(np.arange(-60,N+60),kx,kr),np.ones(61)/61,'same')[60:-60]; U=np.arange(-54,54.1,.5)
    A=np.stack([np.stack([np.interp(mid[i]+U,R,P[i,:,c]) for c in range(3)],-1) for i in range(N)])
    for i in range(N): A[i]-=np.median(np.vstack([A[i,2:12],A[i,-12:-2]]),0)
    tri=lambda k,l:(lambda q:q if q<l else 2*l-1-q)(k%(2*l))
    def fill(a,b,la,lb,fd):
        B=A.copy()
        for i in range(a-fd,b+fd):
            t=(i-a)/(b-a); w=sm(.3,.7,t); l=A[(a-fd-1-tri(max(0,i-a+fd),la))%N]; r=A[(b+fd+tri(max(0,b+fd-1-i),lb))%N]; v=l*(1-w)+r*w; k=min(1,(i-a+fd+1)/(fd+1),(b+fd-i)/(fd+1)); B[i%N]=A[i%N]*(1-k)+v*k if a<=i<b else (A[i%N]*(1-k)+v*k)
        A[:]=B
    fill(14,112,90,100,10); fill(298,482,85,95,4); fill(884,1334,150,100,8)
    x0,y0,x1,y1=112,24,850,650; Z=1; gx,gy=np.meshgrid(np.arange(x0,x1)-cx,np.arange(y0,y1)-cy); th=(np.arctan2(gy,gx)+np.pi)/(2*np.pi)*N; r=np.hypot(gx,gy)
    ti=np.floor(th).astype(int)%N; t2=(ti+1)%N; g=(th-np.floor(th))[...,None]; u=(r-mid[ti])*2+108; ok=(u>1)&(u<len(U)-2); ui=np.clip(u.astype(int),0,len(U)-2); f=(u-ui)[...,None]
    v=((A[ti,ui]*(1-f)+A[ti,ui+1]*f)*(1-g)+(A[t2,ui]*(1-f)+A[t2,ui+1]*f)*g)*ok[...,None]*sm(42,31,np.abs(r-mid[ti]))[...,None]; l=lum(v); al=sm(5,34,l)
    put('ring',x0,y0,np.clip(v/np.maximum(al,.15)[...,None]+10,0,255),al)
if __name__=='__main__':
    cloud('fcurl','front',CH(762,590,838,515,850,450,930,420,1024,370,1024,570,965,620,880,662,768,676))
    cloud('fdrift','front',CH(762,590,838,515,850,450,925,425,1008,385,1012,560,965,612,880,662,768,676),feather=22)
    mass('flowL','front',CH(0,985,80,1000,92,1062,145,1085,215,1170,236,1200,244,1330,236,1430,0,1430),18)
    mass('flowR','front',CH(1024,1075,950,1100,870,1180,840,1255,690,1370,700,1430,1024,1430),18)
    cloud('lcurl','left',CH(650,456,770,350,825,235,925,180,1024,135,1024,365,945,392,862,430,760,456))
    cloud('lwest','left',CH(0,630,140,680,222,770,190,835,110,835,60,775,30,768,0,780),7,24,feather=12)
    mass('llowR','left',CH(1024,1165,950,1180,860,1280,735,1360,735,1446,1024,1446))
    cloud('rwisp','right',CH(150,340,215,322,300,280,330,235,430,205,445,250,385,305,350,340,280,350,200,362))
    cloud('bstreak','back',CH(715,320,850,258,955,180,1024,160,1024,268,920,305,800,336))
    cloud('bwisp','back',CH(735,402,860,332,930,330,926,388,975,436,880,425,800,450))
    cloud('bbank','back',CH(770,714,890,632,1024,560,1024,725,930,722,880,690),7,24,16)
    cloud('bbank2','back',CH(825,816,890,768,960,735,1024,720,1024,822,930,800),7,24,16)
    mass('ltree','left',CH(0,1080,130,1100,235,1165,252,1250,250,1330,244,1446,0,1446),14,key=1230)
    mass('btree','back',CH(0,1175,160,1172,240,1240,288,1360,288,1452,0,1452),14,key=1320)
    sw=[CH(28,1222,90,1138,168,1052,235,962,285,880,300,820,392,860,350,965,255,1090,155,1190,60,1232)]
    mass('rtree','right',CH(0,872,120,868,276,880,296,960,300,1100,340,1190,418,1215,425,1300,336,1390,336,1448,0,1448),20,sw)
    mass('rrail','right',CH(1024,1065,860,1150,790,1240,796,1300,802,1448,1024,1448),14,key=1260)
    sb=[CH(740,850,800,850,995,1250,972,1266,922,1214,836,1085)]
    mass('brock','back',CH(1024,960,940,960,850,1030,775,1150,730,1330,730,1452,1024,1452),22,sb)
    pagoda('ptall','back',CH(98,401,100.4,403,101,437,102.5,464,103,485,109,494,112,502,143,524,181,547,204,555,216,554,216,564,207,572,205,577,160,589,160,612,183,611,184,627,197,637,229,644,221,662,172,672,170,697,197,698,197,718,220,737,252,735,238,757,193,766,183,770,182,795,214,799,215,820,223,829,196,848,98,848),98)
    pagoda('pwide','left',CH(905,590,903.5,622,902,651,895,659,894,679,872,699,839,717,814,726,786,723,784,730,795,740,835,753,839,763,855,765,854,792,831,790,827,807,835,809,814,824,764,824,761,830,781,851,822,860,834,867,833,903,805,907,802,928,814,932,790,941,798,960,812,985,905,985),905)
    pagoda('pdark','front',CH(957,765,955,786,952,798,928,815,892,825,865,827,865,832,876,840,911,849,912,877,904,880,904,891,884,900,845,904,845,909,859,919,897,927,897,957,885,960,885,973,855,988,815,989,826,1002,874,1019,875,1048,868,1050,868,1060,851,1073,811,1075,826,1088,853,1102,855,1117,957,1117),957)
    blossom('bbl','back',CH(0,0,300,0,335,55,290,130,335,195,245,262,155,318,0,322),wood=[(15,CH(-10,172,28,152,60,138,110,140)),(8,CH(100,140,150,130,188,114)),(6,CH(110,140,180,152,222,166)),(9,CH(24,150,40,105,75,65,140,35)),(4,CH(-6,280,20,262,40,256))])
    blossom('bbl2','back',CH(0,330,40,338,90,400,74,418,0,416))
    blossom('bbr','back',CH(1024,270,960,300,925,330,930,352,955,416,1024,420))
    blossom('bbr2','back',CH(1024,842,960,925,900,1028,960,1055,1024,1060),10,46,pink=.08)
    blossom('lbl2','left',CH(0,352,60,356,150,375,248,420,248,452,150,474,0,482),16,48,pink=.10)
    blossom('rbl2','right',CH(0,363,60,383,134,413,134,437,50,458,0,442),13,44)
    blossom('rbr','right',CH(1024,0,950,0,932,45,985,70,900,78,846,150,772,215,790,244,900,238,960,240,926,315,950,334,1024,312),wood=[(6,CH(1030,172,975,178,930,190))])
    blossom('rbr2','right',CH(1024,372,935,405,842,465,900,494,1024,508),10,38)
    blossom('fbl','front',CH(0,0,60,18,62,85,164,88,164,125,115,147,215,190,215,218,150,236,294,268,292,308,150,310,60,300,0,304),20,50,pink=.12,over=(140,206),wood=[(4,CH(-6,212,40,205,80,206))])
    blossom('fbr','front',CH(1024,680,975,688,922,740,928,757,1010,732,983,790,1024,792),16,48)
    x0,y0,x1,y1,im=grab('back',CH(718,42,923,42,923,248,718,248),(),0); yy,xx=np.mgrid[0:im.shape[0],0:im.shape[1]]; put('moon',x0,y0,im,sm(100.2,98.4,np.hypot(xx+x0-820.3,yy+y0-144.6)))
    ring()
    # shelf packing with a 3 px gutter
    W=1536; x=y=h=0; items=sorted(OUT.items(),key=lambda k:-k[1]['im'].shape[0]); 
    shelves=[]
    for n,o in items:
        hh,ww=o['im'].shape[:2]
        s=next((s for s in shelves if s[1]+ww+6<=W and hh+6<=s[2]),None)
        if s is None: s=[y,0,hh+6]; y+=hh+6; shelves.append(s)
        o['u'],o['v']=s[1]+3,s[0]+3; s[1]+=ww+6
    H=(y+3)//4*4; at=np.zeros((H,W,4),'uint8'); meta={}
    for n,o in OUT.items():
        hh,ww=o['im'].shape[:2]; p=np.pad(o['im'],((3,3),(3,3),(0,0)),mode='edge'); at[o['v']-3:o['v']+hh+3,o['u']-3:o['u']+ww+3]=p
        meta[n]=[o['u'],o['v'],ww,hh,o['x'],o['y']]+([o['axis']] if 'axis' in o else [])
    clean(at,meta); mend(at,meta)
    d=os.path.join(root,'src/scene/data'); Image.fromarray(at).save(os.path.join(d,'scenery.webp'),quality=86,alpha_quality=90,method=6)
    json.dump(dict(size=[W,H],rect=meta),open(os.path.join(d,'scenery.json'),'w'),separators=(',',':')); sk={n:[[int(v) for v in np.median(SRC[n][y-6:y+7,x-6:x+7].reshape(-1,3),0)]+[y] for x,y in p] for n,p in dict(front=[(880,30),(880,150),(900,300),(720,640),(760,720),(720,1130),(700,1250),(690,1330),(500,1405)],left=[(700,40),(700,200),(700,330),(850,500),(770,620),(720,1080),(720,1200),(690,1300),(690,1400)],right=[(740,40),(760,200),(880,300),(960,520),(960,640),(800,1150),(790,1260),(600,1330),(620,1425)],back=[(380,40),(680,240),(820,560),(780,650),(780,1000),(720,1120),(490,1200),(490,1300),(490,1380),(490,1435)]).items()}; print(sk); print(W,H,os.path.getsize(os.path.join(d,'scenery.webp')))
    if len(sys.argv)>1: b=Image.new('RGBA',(W,H),(30,60,50,255)); b.alpha_composite(Image.fromarray(at)); b.convert('RGB').save(sys.argv[1])
