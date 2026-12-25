"""Traces the two-tone fold shapes of the trousers from the four references into the leg chart (angle, height).
Usage: python tools/trace_trousers.py proj.json preview_dir   (numpy + pillow). proj.json: per view the projected trouser vertices [x, y, depth] resampled evenly round each row (left leg, then right), plus 'rows', the chart height of each row."""
import json,sys,os
import numpy as np
from PIL import Image,ImageDraw,ImageFilter
root=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..')
NU,NV=90,112; W=NU+1; Q0,Q1=.095,1.062
UW,VH=768,1536
# Silhouettes in the art: x, row, optional chart height
K,N,P,C,B=.36,.296,.271,.243,.205
fc=[(547,600),(548,660),(540,725),(528,800),(515,870),(503,935)]
rc=[(470,600),(475,700),(485,760),(505,840),(525,910),(545,990),(565,1075)]
lc=[(545,610),(548,685),(560,770),(540,870),(500,1050)]
S={
('front','R'):([(365,600),(340,700),(325,800),(310,900),(298,1000),(282,1100),(245,1185,K),(285,1240,N),(253,1265,P),(283,1294,C),(285,1332,B)],
  fc+[(497,1000),(476,1060),(463,1120),(445,1170),(427,1235,K),(393,1257,N),(383,1288,P),(355,1304,C),(352,1332,B)]),
('front','L'):(fc+[(507,1000),(510,1060),(508,1120),(507,1170),(503,1225,K),(535,1260,N),(524,1298,P),(553,1314,C),(557,1340,B)],
  [(615,600),(655,660),(672,710),(677,810),(686,900),(690,1000),(680,1060),(672,1120),(668,1180),(673,1235,K),(640,1262,N),(650,1285,P),(625,1313,C),(625,1340,B)]),
('right','R'):([(442,600),(410,700),(405,800),(415,950),(422,1050),(427,1120),(437,1185),(431,1250,K),(457,1280,N),(445,1300,P),(475,1321,C),(477,1348,B)],
  rc+[(572,1150),(569,1195),(582,1235,K),(559,1270,N),(572,1300,P),(545,1324,C),(545,1348,B)]),
('right','L'):(rc+[(570,1090),(585,1150),(605,1205),(610,1235,K),(650,1262,N),(647,1295,P),(690,1316,C),(695,1345,B)],
  [(615,600),(640,690),(670,800),(690,860),(705,930),(720,1010),(745,1100),(752,1160),(777,1210,K),(760,1260,N),(780,1285,P),(762,1314,C),(765,1345,B)]),
('left','R'):([(430,600),(400,700),(385,800),(350,920),(320,1010),(310,1050),(285,1120),(259,1177,K),(280,1238,N),(255,1262,P),(282,1296,C),(282,1332,B)],
  lc+[(490,1075),(465,1140),(427,1205),(425,1258,K),(410,1272,N),(390,1300,P),(362,1311,C),(360,1332,B)]),
('left','L'):(lc+[(492,1090),(482,1185,K),(498,1236,N),(481,1287,P),(508,1316,C),(520,1335,B)],
  [(615,600),(665,680),(675,710),(673,800),(668,900),(656,1000),(650,1090),(643,1180,K),(619,1240,N),(635,1266,P),(612,1311,C),(577,1335,B)]),
('back','L'):([(322,1060),(310,1150),(297,1182,K),(302,1232,N),(287,1262,P),(309,1318,C),(309,1350,B)],
  [(487,1060),(485,1090),(472,1150),(455,1190),(437,1262,K),(420,1285,N),(407,1308,P),(385,1328,C),(385,1350,B)]),
('back','R'):([(527,1060),(527,1090),(532,1160),(537,1230),(525,1260,K),(545,1298,N),(545,1313,P),(567,1328,C),(567,1350,B)],
  [(690,1050),(687,1100),(689,1160),(684,1230),(687,1268,K),(668,1298,N),(667,1311,P),(652,1326,C),(652,1350,B)]),
}
# What is not trouser cloth, per view
MASK={
'front':[[(180,560),(360,660),(400,560),(520,560),(440,680),(330,770),(340,900),(180,1030)],[(325,745),(395,745),(470,790),(700,1010),(720,1090),(560,960),(330,840)],[(545,560),(600,560),(620,770),(565,770)],[(290,790),(455,790),(455,880),(410,1040),(285,1040)],[(635,800),(720,800),(720,1240),(675,1240),(672,1050),(645,960)],[(530,560),(620,560),(620,600),(530,590)],[(640,560),(720,560),(720,700),(675,690)]],
'right':[[(200,560),(440,560),(425,850),(425,1040),(385,1180),(200,1180)],[(462,560),(500,560),(500,765),(463,765)],[(560,790),(700,790),(690,860),(740,1010),(690,1025),(610,1020),(590,860)],[(590,560),(760,560),(760,780),(690,790),(650,700),(600,650)]],
'left':[[(200,560),(500,560),(430,690),(400,770),(440,770),(340,930),(200,1060)],[(360,745),(435,745),(560,840),(720,990),(720,1060),(560,960),(350,840)],[(310,765),(505,765),(500,890),(440,1025),(305,1015)],[(560,560),(620,560),(655,660),(620,770),(580,768)],[(655,800),(720,800),(720,1210),(660,1210),(648,1060)],[(640,560),(720,560),(720,900),(675,700)]],
'back':[[(280,560),(420,1120),(445,1115),(440,1070),(500,1080),(580,1118),(590,1060),(600,560)],[(280,560),(600,560),(560,1060),(480,1078),(350,1090),(280,1040)],[(625,560),(760,560),(760,900),(715,1070),(690,1090),(625,1060)]],
}
CEN={}
import math
T=math.atan(.815/4.74)
def q_of(row): y=.14+4.74*math.tan(T+math.atan((768-row)/768*math.tan(math.radians(12)))); return .112+(y-.112)/1.178 if y<1.1345 else y-.1545
def sil(pts):
    lab=[(p[0],p[1],p[2]) for p in pts if len(p)>2]; k0=lab[0]
    r0=max(p[1] for p in pts if len(p)<3 and p[1]<=1000) if any(len(p)<3 and p[1]<=1000 for p in pts) else 1000
    q0=q_of(r0); o=[]
    for p in pts:
        if len(p)>2: q=p[2]
        elif p[1]<=r0: q=q_of(p[1])
        else: q=q0+(k0[2]-q0)*(p[1]-r0)/(k0[1]-r0)
        o.append((q,p[0],p[1]))
    o.sort(); return np.array(o)
proj=json.load(open(sys.argv[1])); out=sys.argv[2]
rq=np.array(proj['rows'])
def chart(v,s):
    """raster over (u,q): 0 unknown, 1 shadow, 2 lit, 3 pale; and facing weight"""
    A=np.array(proj[v]).reshape(-1,3); o=0 if s=='L' else W*(NV+1); A=A[o:o+W*(NV+1)].reshape(NV+1,W,3)
    X=A[:,:-1,0]; lo=X.min(1,keepdims=True); hi=X.max(1,keepdims=True); t=(A[:,:,0]-lo)/(hi-lo)
    il,ih=X.argmin(1),X.argmax(1)
    # facing: nearer than the chord between the extremes
    z=A[:,:,2]; zl=np.take_along_axis(z,il[:,None],1); zh=np.take_along_axis(z,ih[:,None],1); face=zl+(zh-zl)*t-z
    Lp,Rp=[sil(x) for x in S[v,s]]
    im=Image.open(f'{root}/references/{v}.png').convert('RGB')
    m=Image.new('L',im.size,0); d=ImageDraw.Draw(m)
    for p in MASK[v]: d.polygon(p,fill=255)
    L=np.asarray(im).astype(float).mean(2); M=np.asarray(m)>0
    q=np.linspace(Q0,Q1,VH); u=np.linspace(0,NU,UW,endpoint=False)
    j=np.interp(q,rq,np.arange(NV+1)); j0=np.clip(j.astype(int),0,NV-1); fj=(j-j0)[:,None]; i0=u.astype(int); fi=(u-i0)[None]
    bil=lambda F:(F[j0][:,i0]*(1-fi)+F[j0][:,i0+1]*fi)*(1-fj)+(F[j0+1][:,i0]*(1-fi)+F[j0+1][:,i0+1]*fi)*fj
    t=np.clip(bil(t),0,1); fc=bil(face)
    xl=np.interp(q,Lp[:,0],Lp[:,1])[:,None]; yl=np.interp(q,Lp[:,0],Lp[:,2])[:,None]; xr=np.interp(q,Rp[:,0],Rp[:,1])[:,None]; yr=np.interp(q,Rp[:,0],Rp[:,2])[:,None]
    px=xl+(xr-xl)*t; py=yl+(yr-yl)*t
    ix=np.clip(px,0,1023).astype(int); iy=np.clip(py,0,1535).astype(int)
    fx=px-ix; fy=py-iy; ix1=np.minimum(ix+1,1023); iy1=np.minimum(iy+1,1535)
    val=(L[iy,ix]*(1-fx)+L[iy,ix1]*fx)*(1-fy)+(L[iy1,ix]*(1-fx)+L[iy1,ix1]*fx)*fy
    bad=M[iy,ix]|(fc<=0)|(q[:,None]>max(Lp[-1,0],Rp[-1,0]))
    return val,bad,np.minimum(t,1-t)
TH={'front':14,'right':14.5,'left':17,'back':18}
if __name__=='__main__':
    res={}
    for (v,s) in S:
        val,bad,e=chart(v,s); res[v,s]=(val,bad,e)
        k=np.where(val<TH[v],30,np.where(val<48,120,230)).astype(np.uint8); rgb=np.stack([k,k,k],2); rgb[bad]=(60,0,60)
        Image.fromarray(rgb[::-1]).save(f'{out}/ch_{v}_{s}.png')
    np.savez(f'{out}/chart.npz',**{f'{v}_{s}_{n}':a for (v,s),r in res.items() for n,a in zip('vbe',r)})
    for s in 'LR':
        sh=Image.new('RGB',(768*4//2,768)); 
        for i,v in enumerate(['front','left','right','back']): sh.paste(Image.open(f'{out}/ch_{v}_{s}.png').resize((384,768)),(i*384,0))
        sh.save(f'{out}/ch_{s}.png')
