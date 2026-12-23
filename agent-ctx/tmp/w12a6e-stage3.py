#!/usr/bin/env python3
"""W12-A6e stage3: final planet verification, HMR-aware.
Waits for dev.log quiet, then runs the full flow with per-step tolerance."""
import json, subprocess, time, sys, os

os.chdir('/home/z/my-project')

def ab(*args, timeout=90):
    try:
        r = subprocess.run(['agent-browser', *args], capture_output=True, text=True, timeout=timeout)
        return (r.stdout + r.stderr).strip()
    except subprocess.TimeoutExpired:
        return 'TIMEOUT'

def uidump():
    with open('agent-ctx/W12-D1b-uidump.js') as f:
        js = f.read()
    out = ab('eval', js, timeout=90)
    try:
        v = json.loads(out)
        if isinstance(v, str):
            v = json.loads(v)
        if isinstance(v, list):
            return v
        return None
    except Exception:
        i = out.find('[{')
        if i >= 0:
            j = out.rfind('}]')
            try:
                v = json.loads(out[i:j+2])
                if isinstance(v, list): return v
            except Exception: pass
        return None

def find(items, text, cls=None, contains=False, ymin=0):
    for it in items or []:
        if (it['t'] == text or (contains and text in it['t'])) and it.get('y', 0) >= ymin and (cls is None or it['cls'] == cls):
            return it
    return None

def click(x, y):
    ab('mouse', 'move', str(x), str(y))
    ab('mouse', 'down', 'left')
    ab('mouse', 'up', 'left')

def shot(path):
    print('SHOT', os.path.basename(path), '->', ab('screenshot', path))

# 0. wait for dev.log quiet (no compile churn from the concurrent F5 agent)
def devlog_size():
    return os.path.getsize('dev.log')
s1 = devlog_size(); time.sleep(18); s2 = devlog_size()
print(f'dev.log delta over 18s: {s2-s1} bytes (0/absent GET-lines = quiet-ish)')
# even if not perfectly quiet, proceed — page loads latest build anyway

# 1. fresh browser
print(ab('close'))
time.sleep(2)
ab('set', 'viewport', '1024', '640')
print(ab('open', 'http://127.0.0.1:3000/'))
for i in range(40):
    time.sleep(2)
    items = uidump()
    if items and any(it['t'] == 'Play' for it in items):
        print(f'boot ok after {(i+1)*2}s'); break
else:
    print('BOOT TIMEOUT'); sys.exit(1)
time.sleep(3.5)

# 2. Play -> Campaign
p = find(uidump(), 'Play', 'TextButton'); print('Play', p)
click(p['x'], p['y']); time.sleep(1.3)
c = find(uidump(), 'Campaign', 'TextButton'); print('Campaign', c)
click(c['x'], c['y']); time.sleep(4.5)
shot('agent-ctx/W12-A6e-02c-campaign-firstrun.png')

# 3. Serpulo CARD (label with y>100) -> OK
items = uidump()
card = find(items, 'Serpulo', 'Label', ymin=100)
ok = find(items, 'OK', 'TextButton', ymin=100)
print('serp card', card, 'OK', ok)
click(card['x'], min(card['y'] + 130, 470)); time.sleep(0.9)
shot('agent-ctx/W12-A6e-02d-card-selected.png')
click(ok['x'], ok['y']); time.sleep(4.0)
shot('agent-ctx/W12-A6e-03-serpulo-initial.png')

# 4. sectorTop evidence
items = uidump()
if items:
    keys = ['Ground', 'Launch', 'launch', 'threat', 'Threat', 'low', 'medium', 'Enemy', 'base', 'Sector', 'captur']
    hits = [it['t'] for it in items if any(k in it['t'] for k in keys)]
    print('SECTORTOP:', hits[:12])
else:
    print('SECTORTOP: uidump failed')

# 5. drag
ab('mouse', 'move', '560', '300'); ab('mouse', 'down', 'left')
for x, y in [(530, 325), (500, 350), (470, 375)]:
    ab('mouse', 'move', str(x), str(y)); time.sleep(0.08)
ab('mouse', 'up', 'left'); time.sleep(1.2)
shot('agent-ctx/W12-A6e-04-serpulo-dragged.png')

# 6. zoom in / clamp out
ab('mouse', 'move', '512', '320')
ab('mouse', 'wheel', '0', '-300'); ab('mouse', 'wheel', '0', '-300')
time.sleep(1.4)
shot('agent-ctx/W12-A6e-05-serpulo-zoomin.png')
ab('mouse', 'wheel', '0', '900'); ab('mouse', 'wheel', '0', '900')
time.sleep(1.4)
shot('agent-ctx/W12-A6e-06-serpulo-zoomout-clamp.png')

# 7. erekir
e = find(uidump(), 'Erekir', 'TextButton')
print('erekir btn', e)
click(e['x'], e['y']); time.sleep(3.2)
shot('agent-ctx/W12-A6e-07-erekir-initial.png')
ab('mouse', 'move', '560', '300'); ab('mouse', 'down', 'left')
ab('mouse', 'move', '490', '350'); ab('mouse', 'up', 'left'); time.sleep(1.2)
shot('agent-ctx/W12-A6e-08-erekir-dragged.png')

# 8. console + close
con = ab('console', timeout=90)
with open('agent-ctx/W12-A6e-console.txt', 'w') as f:
    f.write(con)
errs = [l for l in con.splitlines() if '[error]' in l.lower() or '[warning]' in l.lower()]
print('CONSOLE ERR/WARN lines:', len(errs))
for l in errs[:14]: print(' ', l[:150])
print(ab('close'))
print('=== STAGE3 DONE ===')
