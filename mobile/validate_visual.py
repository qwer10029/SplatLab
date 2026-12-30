"""Local reproducible simulation ablation with a degraded camera and visual outage."""
from visual import *
import sys
root=Path(sys.argv[1])
points=json.loads((root/'plan.json').read_text())['points']
road=Roadmap(root)
class Camera(Renderer):
    blind=False
    def sensor(self,p,rng):
        a=super().sensor(p,rng)
        if self.blind:return np.zeros_like(a)
        a=cv2.GaussianBlur(a,(5,5),1.15)
        a=np.clip(a.astype(float)*.84+8+rng.normal(0,3,a.shape),0,255).astype('u1')
        return cv2.imdecode(cv2.imencode('.jpg',a,[cv2.IMWRITE_JPEG_QUALITY,65])[1],1)
camera=Camera(root)
def trial(seed,vision):
    r=rollout(points,camera,road,vision,seed)
    return {k:v for k,v in r.items() if k not in ('frames','images')}
rows=[]
for seed in [101,202,303,404,505]:
    a,b=trial(seed,False),trial(seed,True)
    print(seed,a['gap'],b['gap'],b['accepted'],b['result'],flush=True)
    rows.append(dict(seed=seed,odometry=a,vision=b))
camera.blind=True
blind=trial(101,True)
print('outage',blind)
(root/'validation.json').write_text(json.dumps(dict(rows=rows,blind=blind),ensure_ascii=False,indent=2))
assert blind['attempts']==9 and blind['accepted']==0 and blind['result']=='视觉定位丢失'
assert all(r['vision']['result']=='到达' and r['vision']['gap']<r['odometry']['gap'] for r in rows)
