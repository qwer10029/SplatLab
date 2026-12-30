"""Read only replay calibrations and depth buffers. Locate depth cells for pointer events."""
from pathlib import Path
import math, json, os
root=Path(__file__).resolve().parent
d=Path(os.getenv('VERIFY_DIR',root/'retest'))
def load(p): return json.loads(Path(p).read_text(encoding='utf-8-sig'))
paths={'room':Path('local/video-162144/replay'),'classic':Path('local/video-204032/replay')}
data={k:(load(p/'poses.json'),(p/'depth.bin').read_bytes()) for k,p in paths.items()}
def predicted(t,u,v):
    meta,db=data[t['key']]
    K=meta['K']
    a,b,c=meta['views'][t['i']]
    L=[x-z*(u/1.2-K[0][2])/K[0][0] for x,z in zip(a,c)]
    T=[y-z*(v/1.2-K[1][2])/K[1][1] for y,z in zip(b,c)]
    det=L[0]*T[2]-L[2]*T[0]
    x=(L[2]*T[3]-T[2]*L[3])/det
    z=(L[3]*T[0]-T[3]*L[0])/det
    Z=c[0]*x+c[2]*z+c[3]
    dx,dy=math.floor(u/3),math.floor(v/3)
    byte=db[t['i']*320*180+dy*320+dx]
    return dict(u=u,v=v,cell=[dx,dy],sceneDepth=byte*.025,groundDepth=Z,passed=.1<Z<20 and (not byte or byte*.025+.055>=Z))
spots=load(d/'mr.json')['spots']
out=[]
for s in spots:
    a=predicted(s,s['x'],s['y'])
    assert a['passed']==s['pass'] and abs(a['groundDepth']-s['Z'])<1e-9
    out.append(dict(key=s['key'],frame=s['frame'],tag=s['tag'],nominal=a))
for f,label in [('clickflow','corner'),('centerflow','center')]:
    rows=load(d/(f+'.json'))['rows']
    assert len(rows)==len(spots)==96
    for s,t,z in zip(spots,rows,out):
        assert all(s[j]==t[j] for j in ('key','i','tag','x','y'))
        b=predicted(t,t['down']['x'],t['down']['y'])
        z[label]=b
        assert b['passed']==(t['outcome']!='depth'),(s,b,t)
        if s['pass']!=b['passed']:
            print(label,t['key'],s['frame'],z['nominal']['cell'],z['nominal']['sceneDepth'],b['cell'],b['sceneDepth'])
    print(f,len(rows),sum(z['nominal']['passed']!=z[label]['passed'] for z in out),'depth decisions changed')
(d/'pixels.json').write_text(json.dumps(out,indent=1),encoding='utf8')

