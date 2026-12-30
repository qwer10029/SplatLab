"""Standard-library verification of the archived report tables. No internet or app needed."""
from pathlib import Path
from statistics import median
from collections import Counter
import json, math, hashlib, sys
if not __debug__:
    raise SystemExit('请在未指定 -O 的 Python 环境中复核。')
root=Path(__file__).resolve().parent
d=root/'measurements'
def load(name):
    return json.loads((d/(name+'.json')).read_text(encoding='utf-8-sig'))
def pct(values,q):
    a=sorted(values);v=(len(a)-1)*q;k=int(v);p=v-k
    return (1-p)*a[k]+p*a[min(k+1,len(a)-1)]
def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def ok(label,*args): print('[通过]',label,*args)
def same(x,y): return math.isclose(x,y,rel_tol=1e-10,abs_tol=1e-24)
manifest=(root/'SHA256SUMS.txt').read_text(encoding='utf-8-sig').splitlines()
for item in manifest:
    h,n=item.split('  ',1)
    assert sha(root/n)==h,n
ok('文件校验',len(manifest))
maps=load('preset/checked')
assert [round(100*(1-x['reach']/x['candidate']),2) for x in maps]==[70.34,78.77,77.52]
assert [x['candidate']-x['above'] for x in maps]==[1027,1227,2560]
q=load('pose/sequence')['rows']
p=[x['psnr'] for x in q if not x['train']]
assert len(q)==662 and len(p)==475 and [round(pct(p,w),2) for w in (.25,.5,.75)]==[29.13,30.47,31.55]
ok('表 2　地图筛选与留出图像',len(p),'帧')
pairs=load('pairs');c=load('comparison');ref=load('reference')
assert len(pairs['segments'])==384
assert len({(v['id'],item[0]) for v in pairs['segments'] for item in v['near']})==2206
assert sha(root/'public/ellipsoids/intersection_utils.py')==c['python_sha256']
js=[p[4] for s in pairs['segments'] for p in s['near']]
assert len(js)==12288 and sum(x>1.00001 for x in js)==11441
for n in ('10','18'):
    assert len(js)==len(ref[n])==c[n]['n']
    err=[abs(k-raw) for k,(raw,free) in zip(js,ref[n])]
    assert all((k>1.00001)==free==(raw>=1) for k,(raw,free) in zip(js,ref[n]))
    for key,stat in [('median',median(err)),('maxAbs',max(err)),('p95',pct(err,.95))]:assert same(stat,c[n][key])
    ok('表 3　作者函数迭代 '+n+' 轮',len(err),'组一致，最大绝对误差',format(max(err),'.4g'))
assert [t['exact'] for t in c['boundary']]==[.9999,1.000005,1.0001]
assert [t['jsFree'] for t in c['boundary']]==[False,False,True]
assert all([t[k] for t in c['boundary']]==[False,True,True] for k in ('upstream10Free','upstream18Free'))
ok('三组解析临界样本中一组判定不同')
s=load('sample');g=load('solver');e=load('endpoints')
assert s['seed']==e['seed']==20261229
assert c['js_sha256']==pairs['sourceHash']==s['source']==g['planner']==load('interaction')['planner']==load('timing')['planner']
for m,u,y,b in zip(maps,s['datasets'],e['datasets'],g['groups']):
    assert m['id']==u['id']==y['id']==b['id']
    assert m['reach']==u['counts']['full'] and m['above']==u['counts']['noVerticalCull']
    assert len(y['pairs'])==len(u['pairs'])==len(b['data'])==40
    for sample,point,z in zip(u['pairs'],y['pairs'],b['data']):
        assert all(sample[k]==point[k] for k in ('start','goal')) and math.dist(point['start'],point['goal'])>=1
        assert sample['track']['dual']==z['dual']
a=[v for group in s['datasets'] for v in group['pairs']]
assert len(a)==120 and all(x['full']['pass'] and x['noVerticalCull']['pass'] and x['zero']['pass'] for x in a)
assert all(x['noSupport']['planned'] and not x['noSupport']['hits'] for x in a)
assert sum(t['noSupport']['gaps']>0 for t in a)==12 and sum(t['noSupport']['gaps'] for t in a)==1695
assert not any(x['full']['gaps'] for x in a)
counts=[sum(x[k]['expanded'] for x in a) for k in ('zero','full')]
assert counts==[86266,25791]
assert all(x['full']['route']==x['noVerticalCull']['route'] for x in a)
delta=max(abs(x['full']['path']-x['noVerticalCull']['path']) for x in a)*100
assert round(delta,2)==2.64
ok('表 4　地面越界 12 → 0，节点扩展',*counts,'，降幅 %.2f%%'%(100*(1-counts[1]/counts[0])))
z=[v for group in g['groups'] for v in group['data']]
assert [sum(q[k] for q in z) for k in ('curves','joints','chords','freeBad')]==[344,224,34400,1814]
assert max(v['iter'] for v in z)==22 and all(v['E']<v['E0'] for v in z)
assert round(100*median(1-x['E']/x['E0'] for x in z),2)==91.64
assert max(v[k] for v in z for k in ('maxOutside','tangentGap','jointGap'))<1e-12
assert sum(v['freeBad']>0 for v in z)==44
cases=load('preset/results')['cases']
assert len(cases)==6 and all(t['dualBallFailed']==0 for t in cases)
assert [sum(t[k] for t in cases) for k in ('raw','short','seg','direct','bad')]==[193,20,1400,146,0]
assert round(median(t['stop_cm'] for t in cases),2)==1.52
ch=load('preset/chords')
assert [i+1 for i,k in enumerate(ch['free']) if k<=1.00001]==list(range(113,193))
assert ch['constrained'].index(min(ch['constrained']))+1==122
ok('表 5、8 与图 6　六条预设路线和 120 条抽样路线的曲线检验')
t=load('timing')
for tag in ('noCull','h0','full'):
    rows=[m for r in t['rows'] for m in r[tag]]
    assert len(rows)==186
    for col in ('ms','search','clip','smooth'):
        stats=t[tag]['total' if col=='ms' else col]
        for name,quant in [('median',.5),('p95',.95)]:assert same(pct([x[col] for x in rows],quant),stats[name])
    ok('表 6　'+tag,'完整规划中位数 / P95  %.2f / %.2f ms'%(t[tag]['total']['median'],t[tag]['total']['p95']))
edge=[q for q in load('edge')['series'] if not q['warmup']]
assert len(edge)==186 and all(t['valid'] and t['paint'] for t in edge)
assert sorted(Counter(x['target'] for x in edge).values())==[31]*6
paints=[x['paint'] for x in edge]
assert [min(paints),median(paints),pct(paints,.95),max(paints)]==[32,48,72,88]
ok('表 7　186 次预设目标切换的中位数 / P95  48 / 72 ms')
assert all(q['track']['ok'] and q['track']['stop']<1.8 for q in a)
assert round(median(q['track']['stop'] for q in a),2)==1.37
assert [sum(q['track']['dual']==0 for q in group['pairs'])for group in s['datasets']]==[25,27,26]
assert all(t['r0']==t['staticStart'] and t['r1']==t['staticEnd'] for t in z)
assert [sum(t[k] for t in z) for k in ('r0','r1')]==[21,21]
assert sum(v['r0'] or v['r1'] for v in z)==34
assert sum(v['dual']>0 and not(v['r0'] or v['r1']) for v in z)==8
assert [sum(k in v['reason'] for v in z)for k in ('ellipsoid','floor')]==[41,3]
ok('表 9　中心轨迹 120 / 120，前后双球 78 / 120')
poses=[load('pose/'+v['id']) for v in maps]
assert [(len(v['info']),len(v['excluded'])) for v in poses]==[(75,0),(67,3),(186,0)]
assert [t['frame'] for t in poses[1]['excluded']]==[188,236,363]
ok('表 10　更新版回放帧数及排除帧，早期版通过数取自存档记录')

mr=load('mr');t=mr['total']
assert [sum(x[k] for x in t) for k in ('n','checked','kept','masked','diff')]==[328,188928,133669,55259,0]
assert max(v['max'] for x in t for v in x['frames'])<1e-8
spots=mr['spots']
assert all(v['raw'] for v in spots)
assert [sum(v['pass'] for v in spots if v['tag']==tag) for tag in ('floor','foreground')]==[37,8]
assert sum(v['pass']==(v['tag']=='floor') for v in spots)==77
ok('表 11、12　328 个机位，188928 个网格像素，实拍标注符合 77 / 96')
cf=load('centerflow');corner=load('clickflow');px=load('pixels')
for flow,label in [(cf,'center'),(corner,'corner')]:
    assert len(flow['rows'])==len(px)==len(spots)==96
    assert Counter(x['outcome']for x in flow['rows'])==dict(success=23,geometry=17,depth=51,disconnected=5)
    for x,p,y in zip(flow['rows'],px,spots):
        assert all(x[k]==y[k] for k in ('key','i','tag','x','y'))
        assert x['trusted'] and x['down']['trusted']
        assert p[label]['passed']==(x['outcome']!='depth')
        if x['outcome']=='success':
            assert x['tag']=='floor' and '已到达' in x['last']['detail']
        else:
            assert x['preserved'] and all(x['retainedFinal'][k]==flow['baseline'][x['key']][k] for k in ('goal','num','marker','detail'))
assert sum(x['corner']['passed']!=x['nominal']['passed'] for x in px)==2
assert all(x['center']['passed']==x['nominal']['passed'] for x in px)
assert all((v['outcome']=='success')==(w['outcome']=='success')for v,w in zip(cf['rows'],corner['rows']))
ok('表 13　两轮各 96 次实拍点击，23 次到达，73 次保留原路线')
rows=load('interaction')['trials']
assert Counter(x['outcome'] for x in rows)==dict(success=31,insufficient=3,guard=1,unavailable=1)
assert sum(x['invalidControls']for x in rows)==72
assert sum(x.get('dual')==0 for x in rows)==23
assert all(x['continuous'] and x['undo'] and x['stop']<1.8 for x in rows if x['outcome']=='success')
assert all(x['rollback'] for x in rows if x['outcome'] in ('guard','unavailable'))
ok('表 14　32 次进入重规划，31 次完成跟踪和撤销，1 次回退')
test=load('detour/node-results');lg=test['long']
assert (lg['expanded'],lg['chords'],lg['states'],lg['dualFails'])==(1809,1100,1460,0)
assert round(lg['curveLength'],3)==13.197 and round(lg['driveLength'],3)==12.978 and round(lg['stopCm'],2)==1.57
assert len(test['scenarios'])==10 and sum(row['dualFails']==0 for row in test['scenarios'])==1
assert all(not(x['failedChords'] or x['failedDrives']) for x in test['scenarios'])
diag=load('detour/diagnostics')
assert round(diag[0]['angle'],1)==343.6 and all(t['failures']==t['ellipsoids'] for t in diag)
assert len(test['results'])==31
for key,expected in [('search',[.48,.97,119.48,150.95]),('planMs',[14.61,20.18,229.92,301.34]),('actionMs',[13.89,21.02,276.00,339.20])]:
    values=[round(pct([v[k][key] for v in test['results']],p),2) for k in ('clear','block') for p in (.5,.95)]
    assert values==expected,(key,values)
events=load('detour/edge-36')['samples']
for key,expected in [('undo',(24,32)),('map',(248,316))]:
    e=[v for v in events if v['target']==key][5:];assert len(e)==31 and all(x['trusted'] for x in e)
    times=[v['paint'] for v in e]
    assert (median(times),pct(times,.95))==expected
assert round(maps[2]['lap']['gap']*100,2)==1.58 and round(maps[2]['lap']['length'],3)==16.596
reg=(d/'regression.txt').read_text(encoding='utf-8-sig')
assert 'duplicates, recovery OK' in reg and 'camera starts 186 OK' in reg and '"server": "passed"' in reg
ok('表 15　通道封堵及分段跟踪，离线重规划响应中位数 / P95  248 / 316 ms')
print('归档测量记录与正文关键统计相符。')

