"""Estimate one metric scale and one ground plane for 3DGS. No closing transform is applied."""
from pathlib import Path
import argparse, json, struct, os
import numpy as np

BASE=Path(__file__).resolve().parents[1]
WORK=Path('/work') if os.name!='nt' else BASE.parent/'work'/'classroom-loop'

def read_scene(path):
    # COLMAP binary records, sorted by capture time rather than database ID.
    index=np.load(path/'audit.npz')
    rg=index['indices']; f=index['frames']
    cams=index['centers']; R=index['rot']
    K=np.asarray(json.loads((path/'audit.json').read_text())['K'])
    buf=(path/'0/points3D.bin').read_bytes()
    n=struct.unpack_from('<Q',buf)[0]
    off=8
    pts=np.empty((n,3));rgb=np.empty((n,3),'u1');err=np.empty(n);lens=np.empty(n,'i');idx= {}
    for i in range(n):
        m,x,y,z,r,g,b,e,k=struct.unpack_from('<QdddBBBdQ',buf,off)
        pts[i]=x,y,z;rgb[i]=r,g,b;err[i]=e;lens[i]=k;idx[m]=i
        off+=51+8*k
    assert off==len(buf)
    buf=(path/'0/images.bin').read_bytes();off=8; records={}
    for _ in range(struct.unpack_from('<Q',buf)[0]):
        off+=64
        end=buf.index(b'\0',off)
        name=buf[off:end].decode();off=end+1
        m=struct.unpack_from('<Q',buf,off)[0];off+=8
        obs=np.frombuffer(buf,dtype=[('xy','<2f8'),('id','<i8')],count=m,offset=off);off+=24*m
        sel=obs[obs['id']>=0]
        records[int(name[:-4])]=(np.array([idx[j] for j in sel['id']]),sel['xy'])
    assert off==len(buf)
    frame=[];xy=[];point=[];dep=[];prob=[]
    for j,i in enumerate(rg):
        ids,pix=records[i]
        with np.load(WORK/'capture'/'depth'/f'{i:04d}.npz') as img:
            u,v=np.floor(pix*.625).astype(int).T;u=u.clip(0,799);v=v.clip(0,449)
            d=img['d'][v,u].astype(float);pr=img['p'][v,u].astype(float)/255.
        frame.append(np.full(len(ids),j,dtype='i'));point.append(ids)
        dep.append(d);prob.append(pr);xy.append(pix)
    frame,point,dep,prob,xy=map(np.concatenate,(frame,point,dep,prob,xy))
    return dict(R=R,C=cams,frames=f,indices=rg,K=K,pts=pts,rgb=rgb,err=err,lens=lens,
                cam_id=frame,pt_id=point,dep=dep,prob=prob,uv=xy)

def norm(x):return x/np.linalg.norm(x)
def q(x):return np.round(np.percentile(x,[0,5,25,50,75,95,100]),4).tolist()

def level(d):
    C,R,f,X,F,P=d['C'],d['R'],d['frames'],d['pts'],d['cam_id'],d['pt_id']
    good=(d['lens']>=3)&(d['err']<1.9)
    heights=np.einsum('ij,ij->i',R[F,2],X[P]-C[F])
    confidence=d['prob']
    votes=np.bincount(P,weights=confidence,minlength=len(X))/d['lens'].clip(1)
    # For a monocular clip the units come from independent depth predictions.
    # Give equal weight to each frame with a reasonable number of reliable floor observations.
    stable=(confidence>.60)&good[P]&(heights>.01)
    ratios=np.array([np.median(d['dep'][m]/heights[m]) for i in range(len(C))
         if np.count_nonzero(m:=stable&(F==i))>=15])
    scale=np.median(ratios)
    assert len(ratios)>20 and 0<scale<100
    print('depth scale per frame',q(ratios),'used',len(ratios))
    begin=norm(np.linalg.svd(C-C.mean(0),full_matrices=False)[2][-1])
    if R[:,2].mean(0)@begin>0:begin*=-1
    cloud=X[(votes>.55)&good]
    rng=np.random.default_rng(73)
    best=0
    for _ in range(450):
        a,b,c=cloud[rng.choice(len(cloud),3,replace=False)]
        t=np.cross(b-a,c-a)
        if np.linalg.norm(t)<1.e-5:continue
        t=norm(t)
        if abs(t@begin)<.96:continue
        mask=abs((cloud-a)@t)*scale<.06
        if mask.sum()>best:keep=mask;best=mask.sum()
    if not best:raise ValueError('no ground plane')
    for lim in [.09,.08,.07,.065,.06]:
        origin=cloud[keep].mean(0)
        U=np.linalg.svd(cloud[keep]-origin,full_matrices=False)[2][-1]
        if U@begin<0:U*=-1
        keep=abs((cloud-origin)@U)*scale<lim
    origin=C[0]-U*(U@(C[0]-origin))
    # Choose horizontal axes from the observed long aisles. This is a single rigid rotation.
    def heading(a,b):
        u=C[(f>=a)&(f<=b)]
        v=np.linalg.svd(u-u.mean(0),full_matrices=False)[2][0]
        return v*np.sign(v@(u[-1]-u[0]))
    right=heading(195,282)-heading(458,563)
    right=norm(right-U*(right@U))
    B=np.stack([right,U,np.cross(right,U)])
    assert np.linalg.det(B)>.9999
    Y=(X-origin)@B.T*scale;A=(C-origin)@B.T*scale
    M=R@B.T
    print('ground points and inliers',len(cloud),int(keep.sum()),'median camera height',np.median(A[:,1]))
    print('camera height quantiles',q(A[:,1]))
    print('camera range',A.min(0),A.max(0),'length',np.linalg.norm(np.diff(A[:,[0,2]],axis=0),axis=1).sum())
    print('first-last xz',np.linalg.norm((A[0]-A[-1])[[0,2]]),'3D',np.linalg.norm(A[0]-A[-1]))
    print('ground height quantiles',q(Y[(votes>.55)&good,1]))
    for i in range(0,len(f),10):
        group=(F>=i)&(F<i+10)&good[P]&(confidence>.5)
        p=Y[P[group],1]
        print(f'{i:03d} f={f[i]:3d} X Y Z',A[i].round(2),'floor 10/50/90',np.round(np.percentile(p,[10,50,90]),3) if len(p) else '-',len(p))
    d.update(C=A,R=M,pts=Y,ground_vote=votes,scale=scale,B=B,origin=origin)
    return d

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('run')
    ap.add_argument('model')
    a=ap.parse_args()
    path=WORK/a.run/a.model
    assert a.run.isalnum() and a.model.isalnum()
    d=level(read_scene(path))
    np.savez(path/'level.npz',**d)
