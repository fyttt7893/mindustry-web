#!/usr/bin/env python3
"""W12-A6e stage4: red attack-sector verification via eval-driven lookAt."""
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
        if isinstance(v, str): v = json.loads(v)
        return v if isinstance(v, list) else None
    except Exception:
        i = out.find('[{')
        if i >= 0:
            j = out.rfind('}]')
            try:
                v = json.loads(out[i:j+2])
                if isinstance(v, list): return v
            except Exception: pass
        return None

def find(items, text, cls=None, ymin=0):
    for it in items or []:
        if it['t'] == text and it.get('y', 0) >= ymin and (cls is None or it['cls'] == cls):
            return it
    return None

def click(x, y):
    ab('mouse', 'move', str(x), str(y)); ab('mouse', 'down', 'left'); ab('mouse', 'up', 'left')

def shot(p): print('SHOT', os.path.basename(p), '->', ab('screenshot', p))

PROBE = """(() => {
  const g = window.__game;
  const walk = (el) => {
    if (!el) return null;
    if (typeof el.lookAt === 'function' && typeof el.selectSector === 'function' && el.planet && el.planet.sectors && el.planet.sectors.length > 10) return el;
    return walk(el.parent);
  };
  for (const child of g.scene.root.children) {
    const d = walk(child);
    if (!d) continue;
    const atk = d.planet.sectors.filter(x => x.hasEnemyBase()).map(x => x.id).sort((a,b)=>a-b);
    return JSON.stringify({planet: d.planet.name, n: atk.length, ids: atk});
  }
  return 'NO-DIALOG';
})()"""

def lookat(sector_id, zoom, select=False):
    js = """(() => {
  const g = window.__game;
  const walk = (el) => {
    if (!el) return null;
    if (typeof el.lookAt === 'function' && typeof el.selectSector === 'function' && el.planet && el.planet.sectors && el.planet.sectors.length > 10) return el;
    return walk(el.parent);
  };
  for (const child of g.scene.root.children) {
    const d = walk(child);
    if (!d) continue;
    const s = d.planet.sectors.find(x => x.id === %d);
    if (!s) return 'NO-SECTOR';
    d.lookAt(s);
    d.zoom = %s;
    d.zoomLerp = %s;
    %s
    return 'OK id=' + s.id + ' enemy=' + s.hasEnemyBase() + ' name=' + s.name();
  }
  return 'NO-DIALOG';
})()""" % (sector_id, zoom, zoom, 'd.selectSector(s);' if select else 'd.selected = null; d.updateSelected();')
    return ab('eval', js, timeout=60)

# --- flow ---
print(ab('close')); time.sleep(2)
ab('set', 'viewport', '1024', '640')
print(ab('open', 'http://127.0.0.1:3000/'))
for i in range(40):
    time.sleep(2)
    items = uidump()
    if items and any(it['t'] == 'Play' for it in items):
        print(f'boot ok {(i+1)*2}s'); break
else:
    print('BOOT TIMEOUT'); sys.exit(1)
time.sleep(3)
p = find(uidump(), 'Play', 'TextButton'); click(p['x'], p['y']); time.sleep(1.3)
c = find(uidump(), 'Campaign', 'TextButton'); click(c['x'], c['y']); time.sleep(4.5)
items = uidump()
card = find(items, 'Serpulo', 'Label', ymin=100)
ok = find(items, 'OK', 'TextButton', ymin=100)
click(card['x'], min(card['y'] + 130, 470)); time.sleep(0.9)
click(ok['x'], ok['y']); time.sleep(4.0)

# live attack-sector dump (task 1 evidence)
print('PROBE:', ab('eval', PROBE, timeout=60)[:900])

# lookAt attack sector 176 (near GZ), zoom in, select for sectorTop evidence
print('L1:', lookat(176, 1.8, True)); time.sleep(1.5)
shot('agent-ctx/W12-A6e-09-attack-sector-176.png')
items = uidump()
if items:
    print('SECTORTOP:', [it['t'] for it in items if any(k in it['t'] for k in ['Enemy', 'base', 'Threat', 'threat', 'Launch', 'Sector', '167', '176'])][:10])

# second attack sector, different area
print('L2:', lookat(0, 1.8, False)); time.sleep(1.5)
shot('agent-ctx/W12-A6e-10-attack-sector-0.png')

# third: sector 242 (megabase area)
print('L3:', lookat(242, 1.8, False)); time.sleep(1.5)
shot('agent-ctx/W12-A6e-11-attack-sector-242.png')

# dark-side test: look at sector then drag 90deg
print('L4:', lookat(207, 1.4, False)); time.sleep(1.0)
ab('mouse', 'move', '512', '320'); ab('mouse', 'down', 'left')
for x, y in [(430, 300), (350, 290), (270, 280)]:
    ab('mouse', 'move', str(x), str(y)); time.sleep(0.08)
ab('mouse', 'up', 'left'); time.sleep(1.5)
shot('agent-ctx/W12-A6e-12-attack-area-dragged.png')

con = ab('console', timeout=90)
with open('agent-ctx/W12-A6e-console2.txt', 'w') as f: f.write(con)
errs = [l for l in con.splitlines() if '[error]' in l.lower() or '[warning]' in l.lower()]
print('CONSOLE ERR/WARN:', len(errs))
for l in errs[:10]: print(' ', l[:140])
print(ab('close'))
print('=== STAGE4 DONE ===')
