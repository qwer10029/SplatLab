"""Robust bundle adjustment with a soft plane prior only for observed floor points."""
from pathlib import Path
import numpy as np
import scipy.sparse as sp
import scipy.linalg
from scipy.spatial.transform import Rotation
from scipy.spatial import cKDTree
import argparse, time

def blocks(indices,js,n):
    l,h,w=js.shape
    return sp.csr_matrix((js.ravel(),(indices[:,None,None]*w+np.arange(w)[None,None,:]+np.zeros((1,h,1),'i')).ravel(),
                          np.arange(0,w*l*h+1,w)),shape=(l*h,w*n))

def refine(d,iterations=10):
    C0=d['C'];X0=d['pts'];R0=d['R'];K=d['K']
    F,P,uv=d['cam_id'],d['pt_id'],d['uv']
    nc,npnt=len(C0),len(X0)
    # Estimate a local floor mode to keep the feet of desks out of the plane prior.
    candidates=(d['ground_vote']>.60)&(d['lens']>=3)&(d['err']<1.6)&(np.abs(X0[:,1])<.065)
    tree=cKDTree(X0[candidates][:,[0,2]])
    near=tree.query(X0[:,[0,2]],k=35)[1]
    ref=np.median(X0[candidates,1][near],axis=1)
    support=candidates&(np.abs(X0[:,1]-ref)<.024)
    print('floor observations for soft prior',int(support.sum()))
    C=C0.copy();X=X0.copy();R=R0.copy()
    start=time.time()
    def report(step,C,X,R):
        pc=np.einsum('ijk,ik->ij',R[F],X[P]-C[F])
        residual=(pc[:,:2]/pc[:,2:3])*np.diag(K)[:2]+K[:2,2]-uv
        norm=np.linalg.norm(residual,axis=1)
        print(f'{step:2d}  mean/median px {norm.mean():.4f} / {np.median(norm):.4f}   floor |y| median/95p (mm)',
              np.round(np.percentile(abs(X[support,1]),[50,95])*1000,2),'max camera shift',round(np.linalg.norm(C-C0,axis=1).max(),4),
              'elapsed',round(time.time()-start,1))
        return pc,residual,norm
    for step in range(iterations):
        pc,e,norm=report(step,C,X,R)
        u,v,z=pc.T
        w=np.sqrt(np.minimum(1,1.4/np.maximum(norm,1e-6)))
        a=K[0,0]*w/z;b=K[1,1]*w/z
        J=np.zeros((len(P),2,3))
        J[:,0,0]=a;J[:,1,1]=b
        J[:,0,2]=-a*u/z;J[:,1,2]=-b*v/z
        Jx=J@R[F]
        Jr=np.cross(pc[:,None,:],J)
        Jc=blocks(F,np.concatenate([-Jx,Jr],axis=2),nc)
        Jp=blocks(P,Jx,npnt)
        error=(e*w[:,None]).ravel()
        gc=Jc.T@error;gp=(Jp.T@error).reshape(-1,3)
        Hc=(Jc.T@Jc).toarray()
        cross=Jc.T@Jp
        hp=(Jp.T@Jp).tobsr(blocksize=(3,3))
        assert np.array_equal(hp.indices,np.arange(npnt))
        H=hp.data.copy()
        # Retain the arbitrary gauge and metric estimate of the unconstrained fit.
        # No endpoint, heading, rectangle, path length or temporal trajectory constraints.
        damping=1e-5 if step<3 else 2e-7
        Hc.flat[::nc*6+1]+=np.tile([20**2]*3+[125**2]*3,nc)+damping*np.diag(Hc)
        gc.reshape(nc,6)[:,:3]+=(C-C0)*20**2
        gc.reshape(nc,6)[:,3:]+=Rotation.from_matrix(R@R0.transpose(0,2,1)).as_rotvec()*125**2
        H[:,range(3),range(3)]+=1.5**2+damping*H[:,range(3),range(3)]
        gp+=(X-X0)*1.5**2
        prior=support.astype(float)*min(1,(step+1)*.40)**2/(.012**2)
        H[:,1,1]+=prior;gp[:,1]+=prior*X[:,1]
        Hinv=sp.bsr_matrix((np.linalg.inv(H),np.arange(npnt),np.arange(npnt+1)),shape=(npnt*3,npnt*3))
        W=cross@Hinv
        S=Hc-(W@cross.T).toarray()
        dc=scipy.linalg.solve(S,-gc+W@gp.ravel(),assume_a='pos')
        dp=-Hinv@(gp.ravel()+cross.T@dc)
        C+=dc.reshape(nc,6)[:,:3]
        R=Rotation.from_rotvec(dc.reshape(nc,6)[:,3:]).as_matrix()@R
        X+=dp.reshape(-1,3)
    _,_,err=report(iterations,C,X,R)
    assert np.isfinite(C).all() and np.linalg.norm(C-C0,axis=1).max()<.15
    d.update(C=C,R=R,pts=X,ground_prior=support,err=np.bincount(P,weights=err)/d['lens'].clip(1))
    return d
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('run')
    parser.add_argument('model')
    args=parser.parse_args()
    assert args.run.isalnum() and args.model.isalnum()
    path=Path('/work')/args.run/args.model
    np.savez(path/'ground.npz',**refine(dict(np.load(path/'level.npz'))))
