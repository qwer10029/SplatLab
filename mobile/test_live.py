"""HTTP step regression. Requires active video scene."""
from urllib.request import Request,urlopen
from urllib.error import HTTPError
from pathlib import Path
import time,json,secrets,numpy as np
from direct import Roadmap
url='http://127.0.0.1:8770/'
name=json.load(urlopen(url+'status'))['id']
root=Path('/data')/name
def send(seq,fail=False):
    data=dict(id=name,seq=seq,token=token)
    if seq==0:data['points']=path
    try:r=json.load(urlopen(Request(url+'tick',json.dumps(data).encode(),{'X-GS':'1'})))
    except HTTPError as e:
        if fail and e.code==400:return
        print(e.read());raise
    assert not fail and r['seq']==seq
    return r
for file in ['plan','detour']:
    path=json.loads((root/(file+'.json')).read_text())['points']
    token=secrets.token_hex(14);frames=[];elapsed=[]
    for i in range(600):
        t=time.monotonic();r=send(i);elapsed.append(time.monotonic()-t)
        if i in (0,3):assert send(i)==r
        if i==1:send(3,True)
        frames.append(r['frame'])
        if 'result' in r:break
    assert send(i)==r
    report={k:v for k,v in r.items() if k not in ('frame','image','token')}
    report.update(p95_ms=round(float(np.percentile(elapsed[1:],95)*1000),2),frames=frames)
    road=Roadmap(root)
    report['direct_clear']=bool(road.free(np.array(path[0]),np.array(path[-1])))
    print(file,{k:v for k,v in report.items() if k!='frames'},flush=True)
    (root/(file+'-live.json')).write_text(json.dumps(report,ensure_ascii=False))
    assert r['result']=='到达' and r['gap']<.05
    if file=='detour':assert not report['direct_clear']
