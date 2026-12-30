from direct import Roadmap
from pathlib import Path
import json,sys,numpy as np
root=Path(sys.argv[1])
a=np.load(root/'anchors.npz')
registered=json.loads((root/'registered.json').read_text())
i=registered.index('0025.jpg')
v=a['views'][i];C=a['cameras'][i]
d=v[:3,:3].T@np.linalg.inv(a['K'])@[394,249,1]
target=C-d*C[1]/d[1];target[1]=.14
print('bottle',target)
m=Roadmap(root)
plan=m.plan(a['cameras'][0,[0,2]],target)
print(plan)
(root/'plan.json').write_text(json.dumps(plan))
(root/'goal.json').write_text(json.dumps(dict(name='酒精喷雾瓶',xyz=target.tolist()),ensure_ascii=False))
