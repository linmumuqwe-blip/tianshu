
import os, subprocess, io, sys
files = []
for root, dirs, fs in os.walk('src/main'):
    if 'node_modules' in root: continue
    for f in fs:
        if f.endswith('.ts') and 'test' not in f:
            files.append(os.path.join(root,f).replace('\\','/'))
def show(ref, path):
    p = subprocess.run(['git','show', ref+':'+path], capture_output=True)
    if p.returncode != 0: return None
    return p.stdout.decode('utf-8','replace')
rows=[]
for path in files:
    cur = io.open(path, encoding='utf-8').read()
    c_ts = cur.count('天枢')
    c_cs = cur.count('Cherry Studio')
    if c_cs == 0 and c_ts == 0: continue
    m = show('main', path)
    if m is None:
        rows.append((path, 'NEW', c_ts, c_cs))
        continue
    m_ts = m.count('天枢'); m_cs = m.count('Cherry Studio')
    if m_ts > 0 and c_ts < m_ts:
        rows.append((path, 'REGRESS(%d->%d)'%(m_ts,c_ts), c_ts, c_cs))
for r in rows: print(r[0], r[1], 'ts=%d cs=%d'%(r[2],r[3]))
print('total flagged', len(rows))
