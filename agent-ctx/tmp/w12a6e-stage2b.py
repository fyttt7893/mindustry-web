#!/usr/bin/env python3
"""W12-A6e stage2b: memory-lean planet verification (server already running).
Parses uidump JSON to find button coordinates dynamically."""
import json, subprocess, time, sys

def ab(*args, timeout=60):
    r = subprocess.run(['agent-browser', *args], capture_output=True, text=True, timeout=timeout)
    out = (r.stdout + r.stderr).strip()
    return out

def uidump():
    with open('/home/z/my-project/agent-ctx/W12-D1b-uidump.js') as f:
        js = f.read()
    out = ab('eval', js, timeout=60)
    # out may be a JSON-quoted string
    try:
        v = json.loads(out)
        if isinstance(v, str):
            v = json.loads(v)
        if isinstance(v, list):
            return v
        return None  # e.g. 'NO-GAME' while booting
    except Exception:
        # try to find the embedded array
        i = out.find('[{')
        if i >= 0:
            j = out.rfind('}]')
            try:
                v = json.loads(out[i:j+2])
                if isinstance(v, list):
                    return v
            except Exception:
                pass
        return None

def find(items, text, cls=None, contains=False):
    for it in items:
        if (it['t'] == text or (contains and text in it['t'])) and (cls is None or it['cls'] == cls):
            return it
    return None

def click(x, y):
    ab('mouse', 'move', str(x), str(y))
    ab('mouse', 'down', 'left')
    ab('mouse', 'up', 'left')

def shot(path):
    print(ab('screenshot', path))

# 0. fresh page, small viewport (memory-lean)
ab('set', 'viewport', '1024', '640')
print(ab('open', 'http://127.0.0.1:3000/'))
# wait for boot: uidump returns data once the scene exists
for i in range(40):
    time.sleep(2)
    items = uidump()
    if items and any(it['t'] == 'Play' for it in items):
        print(f'boot ok after {(i+1)*2}s'); break
else:
    print('BOOT TIMEOUT'); sys.exit(1)
time.sleep(3)

# 1. Play
p = find(uidump(), 'Play', 'TextButton'); print('Play', p)
click(p['x'], p['y']); time.sleep(1.2)
# 2. Campaign
c = find(uidump(), 'Campaign', 'TextButton'); print('Campaign', c)
click(c['x'], c['y']); time.sleep(4.5)
shot('/home/z/my-project/agent-ctx/W12-A6e-02b-campaign-firstrun-1024.png')
items = uidump()
ok = find(items, 'OK', 'TextButton'); print('OK', ok)
serp_label = find(items, 'Serpulo', 'Label', contains=True)
print('serp card label', serp_label)
# click the Serpulo CARD (below its top label)
click(serp_label['x'], min(serp_label['y'] + 120, 480)); time.sleep(0.8)
click(ok['x'], ok['y']); time.sleep(3.5)
shot('/home/z/my-project/agent-ctx/W12-A6e-03-serpulo-initial.png')

# 3. sectorTop evidence
items = uidump()
names = [it['t'] for it in items]
print('SECTORTOP-AREA:', [t for t in names if any(k in t for k in ['Ground', 'Launch', 'threat', 'Threat', 'low', 'Enemy', 'base'])])

# 4. drag
ab('mouse', 'move', '560', '300')
ab('mouse', 'down', 'left')
for x, y in [(520, 330), (480, 360), (440, 390)]:
    ab('mouse', 'move', str(x), str(y)); time.sleep(0.08)
ab('mouse', 'up', 'left'); time.sleep(1.0)
shot('/home/z/my-project/agent-ctx/W12-A6e-04-serpulo-dragged.png')

# 5. zoom in x2 then clamp-out
ab('mouse', 'move', '512', '320')
ab('mouse', 'wheel', '0', '-300'); ab('mouse', 'wheel', '0', '-300')
time.sleep(1.2)
shot('/home/z/my-project/agent-ctx/W12-A6e-05-serpulo-zoomin.png')
ab('mouse', 'wheel', '0', '800'); ab('mouse', 'wheel', '0', '800')
time.sleep(1.2)
shot('/home/z/my-project/agent-ctx/W12-A6e-06-serpulo-zoomout-clamp.png')

# 6. erekir
items = uidump()
erek = find(items, 'Erekir', 'TextButton'); print('Erekir btn', erek)
click(erek['x'], erek['y']); time.sleep(3.0)
shot('/home/z/my-project/agent-ctx/W12-A6e-07-erekir-initial.png')
# small drag on erekir
ab('mouse', 'move', '560', '300')
ab('mouse', 'down', 'left')
ab('mouse', 'move', '480', '360')
ab('mouse', 'up', 'left'); time.sleep(1.0)
shot('/home/z/my-project/agent-ctx/W12-A6e-08-erekir-dragged.png')

# 7. console + close
con = ab('console', timeout=60)
with open('/home/z/my-project/agent-ctx/W12-A6e-console.txt', 'w') as f:
    f.write(con)
errs = [l for l in con.splitlines() if '[error]' in l or '[warning]' in l]
print('CONSOLE ERR/WARN LINES:', len(errs))
for l in errs[:12]: print(' ', l[:160])
print(ab('close'))
print('=== STAGE2B DONE ===')
