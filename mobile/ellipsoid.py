"""Splat-Nav K(s), specialized to a translating sphere and a static 3D ellipsoid.
See https://arxiv.org/abs/2403.02751 Sec IV. CPU vectorized implementation.
Coordinates are metres. Test the full segment, not samples of it.
"""
import numpy as np

RADIUS=.28/3
# sphere centre, not ground contact. Floor observations excluded below.
HEIGHT=.115
CHI2_3_95=7.814727903

def segment_k(offset,velocity,variance,radius=RADIUS):
    # Inputs in the principal frame of each obstacle. For fixed s, minimize
    # the convex quadratic over t in [0,1]. Then maximize the concave envelope.
    lo=np.zeros(len(offset));hi=np.ones(len(offset));best=lo.copy()
    for _ in range(16):
        s=(lo+hi)/2
        u=s[:,None]
        den=variance*(1-u)+radius**2*u
        weight=u*(1-u)/den
        t=-(weight*offset*velocity).sum(1)/np.maximum((weight*velocity**2).sum(1),1e-24)
        displacement=offset+np.clip(t,0,1)[:,None]*velocity
        sq=displacement**2
        best=np.maximum(best,(weight*sq).sum(1))
        grad=((variance*(1-u)**2-radius**2*u**2)*sq/den**2).sum(1)
        lo=np.where(grad>0,s,lo);hi=np.where(grad>0,hi,s)
    return best

if __name__=='__main__':
    # Equal semiaxes reduce to exact swept sphere vs sphere distances.
    q=np.array([[-2,.19,0],[-2,.21,0],[.4,0,0],[.2,0,0]])
    u=np.array([[4,0,0],[4,0,0],[1,0,0],[0,0,0]])
    assert np.allclose(segment_k(q,u,np.full_like(q,.01),.1),np.array([.19,.21,.4,.2])**2/.04)
    # Same centre and segment, long axis parallel vs perpendicular.
    k=segment_k(q[:2],u[:2],np.array([[.09,.0004,.0004],[.0004,.09,.0004]]),.1)
    assert k[0]>1 and k[1]<1
    print('K(s) checks passed',k)
