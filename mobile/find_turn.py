"""Seek a reachable goal on the measured floor that requires a detour."""
from direct import *
import sys,json
r=Path(sys.argv[1]);road=Roadmap(r)
a=np.array(json.loads((r/'plan.json').read_text())['points'][0])
pts=road.seed[road.support(road.seed)]
seen=set();routes=[]
for b in pts[np.argsort(-np.linalg.norm(pts-a,axis=1))]:
    key=tuple(np.round(b/.24))
    if key in seen or not road.free(b,b):continue
    seen.add(key)
    if road.free(a,b):continue
    try:plan=road.plan(a,[b[0],0,b[1]],True)
    except ValueError:continue
    p=np.array(plan['points'])
    if road.free(a,p[-1]) or plan['length']<1:continue
    v=np.diff(p,axis=0)
    turn=np.max(np.abs(np.diff(np.unwrap(np.arctan2(v[:,1],v[:,0])))))
    routes.append((float(turn),plan))
    if len(routes)>=15:break
print('candidates',len(routes),'areas',len(seen),flush=True)
if routes:
    best=max(routes,key=lambda x:x[0]*x[1]['length'])
    print(best)
    (r/'detour.json').write_text(json.dumps(best[1]))
