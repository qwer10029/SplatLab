"""Scene conventions shared by training, validation and export."""
from pathlib import Path
import json, os
import numpy as np

if os.name=='nt':
    BASE=Path(__file__).resolve().parents[2]
    WORK=BASE/'work'/'classroom-loop'
    OUT=BASE/'local'/'video-204032-loop'
else:
    WORK=Path('/work')
    OUT=Path('/out')
CAP=WORK/'capture'

def read_json(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))

def save_json(path,obj):
    Path(path).write_text(json.dumps(obj,ensure_ascii=False,allow_nan=False,separators=(',',':')),encoding='utf-8')

def views_from(d):
    C=d['C'];R=d['R']
    M=np.tile(np.eye(4),(len(C),1,1))
    M[:,:3,:3]=R
    M[:,:3,3]=-np.einsum('ijk,ik->ij',R,C)
    return M

def camera_K(d,width):
    K=d['K'].copy()
    K[:2]*=width/1280.
    return K

def unpack(file):
    a=np.fromfile(file,np.uint8).reshape(-1,32)
    f=a.view('<f4')
    q=a[:,28:].astype(np.float32)-128
    q=q/np.maximum(1e-8,np.linalg.norm(q,axis=1,keepdims=True))
    return (np.ascontiguousarray(f[:,:3]),q,np.ascontiguousarray(f[:,3:6]),a[:,27].astype('f')/255,a[:,24:27].astype('f')/255)

def pack(p,q,s,a,rgb):
    assert all(np.isfinite(v).all() for v in (p,q,s,a,rgb))
    b=np.zeros((len(p),32),np.uint8)
    f=b.view('<f4')
    f[:,:3]=p;f[:,3:6]=s
    b[:,24:27]=np.clip(np.rint(rgb*255),0,255).astype('u1')
    b[:,27]=np.clip(np.rint(a*255),0,255).astype('u1')
    b[:,28:]=np.clip(np.rint(q*127+128),0,255).astype('u1')
    return b

def tensor(x):
    import torch
    return torch.as_tensor(np.ascontiguousarray(x),device='cuda',dtype=torch.float32)

def load_train(path):
    spec=read_json(path/'train.json')
    return dict(np.load(WORK/spec['run']/spec['model']/(spec['geometry']+'.npz')))
