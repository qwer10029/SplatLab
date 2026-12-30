"""Compare public Splat-Plan routine against exported project queries on CPU."""
import json,sys,pathlib,os,hashlib
import numpy as np, torch
root=pathlib.Path(__file__).resolve().parent
sys.path.insert(0,str(root/'public'))
from ellipsoids.intersection_utils import compute_intersection_linear_motion
d=pathlib.Path(os.getenv('VERIFY_DIR',root/'retest'))
inp=d if (d/'pairs.json').is_file() else root/'measurements'
if '--stdout' not in sys.argv:d.mkdir(exist_ok=True,parents=True)
v=json.loads((inp/'pairs.json').read_text('utf8'))
torch.set_num_threads(1)
torch.set_default_dtype(torch.float64)
T=torch.tensor
ans={str(it):[] for it in (10,18)}
for r in v['segments']:
    entries=r['near']
    ids,centers,u,axes,ks,ts=zip(*entries)
    axes=T(axes)
    x0=T([r['a'][0],v['height'],r['a'][1]])
    delta=T([r['b'][0],v['height'],r['b'][1]])-x0
    for it in (10,18):
        out=compute_intersection_linear_motion(x0,delta,T(u).transpose(1,2),axes,T(centers),S_B=float(v['radius']),collision_type='sphere',mode='bisection',N=it)
        kval=out['K_opt'].numpy()
        assert np.isfinite(kval).all()
        raw=out['is_not_intersect'].numpy()
        for j,k in enumerate(kval):
            ans[str(it)].append((ks[j],float(k),bool(raw[j])))
summary={'pytorch':torch.__version__,'numpy':np.__version__,'segments':len(v['segments']),'ellipsoids':v['distinct'],'ref':'e996e229daca4e25703a13243541371290a6f7f8','js_sha256':v['sourceHash'],'python_sha256':hashlib.sha256((root/'public/ellipsoids/intersection_utils.py').read_bytes()).hexdigest()}
for it,s in ans.items():
    q=np.asarray(s);js,ref,raw=q.T;err=np.abs(js-ref)
    summary[it]=dict(n=len(q),jsSeparated=int(sum(js>1.00001)),jsBlocked=int(sum(js<=1.00001)),nativeMismatch=int(sum((js>1.00001)!=raw)),alignedMismatch=int(sum((js>1.00001)!=(ref>1.00001))),median=float(np.median(err)),p95=float(np.percentile(err,95)),maxAbs=float(err.max()),minToThreshold=float(np.min(np.abs(js-1.00001))))
assert summary['18']['maxAbs']<1e-8 and not summary['18']['alignedMismatch']
synthetic=json.loads((inp/'near_contact.json').read_text('utf8'))
ids,centers,u,axes,ks,ts=zip(*synthetic['near'])
x0=T([synthetic['a'][0],v['height'],synthetic['a'][1]])
delta=T([synthetic['b'][0],v['height'],synthetic['b'][1]])-x0
flags=[]
for count in (10,18):
 out=compute_intersection_linear_motion(x0,delta,T(u).transpose(1,2),T(axes),T(centers),S_B=float(v['radius']),collision_type='sphere',mode='bisection',N=count)
 flags.append(out['K_opt'].tolist())
summary['boundary']=[dict(exact=a, js=k, jsFree=k>1.00001, upstream10=c,upstream18=e,upstream10Free=c>=1,upstream18Free=e>=1) for a,k,c,e in zip(synthetic['targets'],ks,*flags)]
assert [e['jsFree'] for e in summary['boundary']]==[False,False,True]
assert [e['upstream10Free'] for e in summary['boundary']]==[False,True,True]
values={k:[[v,w] for _,v,w in data] for k,data in ans.items()}
if '--stdout' in sys.argv:
    print(json.dumps({'summary':summary, 'values':values},separators=(',',':')))
else:
    (d/'comparison.json').write_text(json.dumps(summary),encoding='utf8')
    (d/'reference.json').write_text(json.dumps(values,separators=(',',':')),encoding='utf8')
    print(json.dumps(summary))

