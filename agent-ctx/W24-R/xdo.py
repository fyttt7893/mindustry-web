#!/usr/bin/env python3
"""W24-R: XTEST input injector via python-xlib (display.xtest_fake_input).

Usage: DISPLAY=:99 python3 xdo.py move|click|key <args>
"""
import sys, time
from Xlib import display, X, XK

MOTION, KEYPRESS, KEYRELEASE, BTNPRESS, BTNRELEASE = 6, 2, 3, 4, 5

def main():
    cmd = sys.argv[1]
    d = display.Display()

    if cmd == 'move':
        d.xtest_fake_input(MOTION, 0, 0, X.NONE, int(sys.argv[2]), int(sys.argv[3]))
        d.sync()
    elif cmd == 'click':
        x, y = int(sys.argv[2]), int(sys.argv[3])
        d.xtest_fake_input(MOTION, 0, 0, X.NONE, x, y); d.sync(); time.sleep(0.03)
        d.xtest_fake_input(BTNPRESS, 1); d.sync(); time.sleep(0.06)
        d.xtest_fake_input(BTNRELEASE, 1); d.sync()
    elif cmd == 'key':
        name = sys.argv[2]
        ks = getattr(XK, 'XK_' + name, None) or getattr(XK, 'XK_' + name.lower(), None)
        if ks is None:
            raise SystemExit('unknown key ' + name)
        code = d.keysym_to_keycode(ks)
        if code == 0:
            raise SystemExit('no keycode for ' + name)
        d.xtest_fake_input(KEYPRESS, code); d.sync(); time.sleep(0.06)
        d.xtest_fake_input(KEYRELEASE, code); d.sync()
    else:
        raise SystemExit(__doc__)
    print('OK', cmd)

main()
