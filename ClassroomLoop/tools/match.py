"""Build a restricted matching graph and verify its edges using two-view geometry."""
from pathlib import Path
import argparse, json, sqlite3, time
import numpy as np
import pycolmap as pc
import torch

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('run')
    ap.add_argument('--span',type=int,default=15,help='maximum local gap in source video frames')
    ap.add_argument('--wrap',type=int,default=26,help='maximum gap across the end of the clip')
    ap.add_argument('--ratio',type=float,default=.77)
    ap.add_argument('--focal',type=float,default=0)
    ap.add_argument('--reproj',type=float,default=2.5)
    args=ap.parse_args()
    assert args.run.isalnum()
    cap=Path('/work/capture')
    root=Path('/work')/args.run
    frames=json.loads((cap/'frames.json').read_text())['frames']
    n=len(frames)
    pc.logging.minloglevel=pc.logging.WARNING
    db=root/'matches.db'
    with sqlite3.connect('file:/work/capture/features.db?mode=ro',uri=True) as source:
        if source.execute('SELECT count(*) FROM descriptors').fetchone()[0]!=n:
            raise RuntimeError('Finish feature extraction first')
        root.mkdir(exist_ok=False)
        (root/'matching.json').write_text(json.dumps(vars(args)))
        with sqlite3.connect(db) as dst: source.backup(dst)
    c=sqlite3.connect(db)
    images=list(c.execute('SELECT image_id,name FROM images ORDER BY name'))
    assert len(images)==n
    desc={}
    for k,rows,cols,d in c.execute('SELECT image_id,rows,cols,data FROM descriptors'):
        v=torch.from_numpy(np.frombuffer(d,'u1').copy().reshape(rows,cols)).float().cuda()
        desc[k]=torch.nn.functional.normalize(v).half()
    if args.focal:
        c.execute("UPDATE cameras SET params=?, prior_focal_length=1",
                  (np.array([args.focal,args.focal,640,360],'<f8').tobytes(),))
    print('features quantiles',np.percentile([len(d) for d in desc.values()],[0,25,50,75,100]))
    pairs=[]; stats=[]; start=time.time()
    for i,(id1,name1) in enumerate(images):
        for j in range(i+1,n):
            diff=frames[j]-frames[i]
            iswrap=frames[-1]-diff<args.wrap
            if diff>args.span and not iswrap:continue
            id2,name2=images[j]
            lo,hi=sorted([id1,id2])
            a,b=desc[lo],desc[hi]
            scores=a@b.T
            v,idx=scores.topk(2,dim=1)
            v=v.float()
            back=scores.argmax(dim=0)
            u=torch.arange(len(a),device=a.device)
            ok=(back[idx[:,0]]==u)&(v[:,0]>.76)&((1-v[:,0])<args.ratio**2*(1-v[:,1]))
            m=torch.stack([u[ok],idx[ok,0]],1).cpu().numpy().astype('<u4')
            if len(m)<16:continue
            pid=lo*2147483647+hi
            c.execute('INSERT INTO matches (pair_id,rows,cols,data) VALUES (?,?,?,?)',(pid,len(m),2,m.tobytes()))
            pairs.append(name1+' '+name2)
            stats.append((i,j,int(iswrap),pid,len(m)))
    c.commit();c.close()
    (root/'pairs.txt').write_text(chr(10).join(pairs)+chr(10))
    print('matched',len(pairs),'time',round(time.time()-start,1))
    opt=pc.TwoViewGeometryOptions()
    opt.ransac.max_error=args.reproj
    opt.ransac.max_num_trials=3000
    opt.min_num_inliers=16
    pc.verify_matches(str(db),str(root/'pairs.txt'),opt)
    with sqlite3.connect(db) as c:
        counts=dict(c.execute('SELECT pair_id,rows FROM two_view_geometries'))
    table=[[i,j,w,m,counts.get(pid,0)] for i,j,w,pid,m in stats]
    (root/'pairs.json').write_text(json.dumps(table))
    print('verified',sum(r>0 for r in counts.values()),'adjacent',np.percentile([q for i,j,w,m,q in table if j==i+1],[0,10,50,100]))
    print('wrap matches',[(i,j,r) for i,j,w,m,r in table if w and r>=30])
    print('seconds',round(time.time()-start,1))

if __name__=='__main__':main()
