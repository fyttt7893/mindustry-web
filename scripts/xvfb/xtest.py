#!/usr/bin/env python3
"""W22 Task 0.3: XTEST input injection via python-xlib (xdotool replacement).

Runs against the Xvfb display used by the Java Mindustry baseline client,
allowing scripted mouse/keyboard automation for pixel-level baseline capture.

Usage:
  xtest.py move <x> <y>
  xtest.py click <button> [x] [y]     # button: 1=left 3=right
  xtest.py dblclick <x> <y>
  xtest.py drag <x1> <y1> <x2> <y2> [steps]
  xtest.py key <keysym>               # e.g. Return, Escape, w, F11
  xtest.py type <text>                 # ASCII text via keysyms
  xtest.py scroll <amount>             # 4=up 5=down wheel events

Coordinates are root-window absolute (1280x720 unless Xvfb started larger).
"""
import sys
import time

from Xlib import X, display, XK
from Xlib.ext import xtest

D = None


def get_display():
    global D
    if D is None:
        D = display.Display(":99")
    return D


def sync():
    get_display().sync()


def warp_pointer(x, y):
    d = get_display()
    root = d.screen().root
    root.warp_pointer(x, y)
    d.sync()
    # XTEST MotionNotify for applications tracking motion (GLFW does)
    xtest.fake_input(d, X.MotionNotify, x=x, y=y)
    d.sync()


def button_event(press, button, x=None, y=None):
    d = get_display()
    if x is not None and y is not None:
        warp_pointer(x, y)
        time.sleep(0.04)
    xtest.fake_input(d, X.ButtonPress if press else X.ButtonRelease, button)
    d.sync()


def click(button=1, x=None, y=None):
    button_event(True, button, x, y)
    time.sleep(0.06)
    button_event(False, button)


def dblclick(x, y):
    click(1, x, y)
    time.sleep(0.12)
    click(1, x, y)


def drag(x1, y1, x2, y2, steps=30):
    warp_pointer(x1, y1)
    time.sleep(0.08)
    button_event(True, 1)
    for i in range(1, steps + 1):
        x = x1 + (x2 - x1) * i // steps
        y = y1 + (y2 - y1) * i // steps
        xtest.fake_input(get_display(), X.MotionNotify, x=x, y=y)
        get_display().sync()
        time.sleep(0.012)
    time.sleep(0.05)
    button_event(False, 1)


def press_key(keysym_name):
    d = get_display()
    keysym = XK.string_to_keysym(keysym_name)
    if keysym == 0 and len(keysym_name) == 1:
        keysym = ord(keysym_name.upper())
    if keysym == 0:
        print(f"unknown keysym: {keysym_name}", file=sys.stderr)
        sys.exit(2)
    code = d.keysym_to_keycode(keysym)
    if code == 0:
        # unmapped keysym: use XTEST virtual keycode (255+keycode space)
        code = 255 + (keysym % 200)
    xtest.fake_input(d, X.KeyPress, detail=code)
    d.sync()
    time.sleep(0.05)
    xtest.fake_input(d, X.KeyRelease, detail=code)
    d.sync()


def type_text(text):
    for ch in text:
        keysym = ord(ch)
        # simple shift handling for uppercase/symbols
        if ch.isupper() or ch in "!@#$%^&*()_+{}:<>?~":
            # hold shift while pressing key
            d = get_display()
            shift_code = d.keysym_to_keycode(XK.XK_Shift_L)
            xtest.fake_input(d, X.KeyPress, detail=shift_code)
            d.sync()
            press_key(ch)
            xtest.fake_input(d, X.KeyRelease, detail=shift_code)
            d.sync()
        else:
            press_key(ch)
        time.sleep(0.05)


def scroll(amount):
    d = get_display()
    btn = 4 if amount > 0 else 5
    for _ in range(abs(amount)):
        xtest.fake_input(d, X.ButtonPress, btn)
        d.sync()
        time.sleep(0.03)
        xtest.fake_input(d, X.ButtonRelease, btn)
        d.sync()
        time.sleep(0.03)


def main():
    args = sys.argv[1:]
    if not args:
        print(__doc__)
        sys.exit(1)
    cmd, rest = args[0], args[1:]
    if cmd == "move" and len(rest) == 2:
        warp_pointer(int(rest[0]), int(rest[1]))
    elif cmd == "click" and len(rest) >= 1:
        btn = int(rest[0])
        x = int(rest[1]) if len(rest) > 1 and rest[1] != "-" else None
        y = int(rest[2]) if len(rest) > 2 and rest[2] != "-" else None
        click(btn, x, y)
    elif cmd == "dblclick" and len(rest) == 2:
        dblclick(int(rest[0]), int(rest[1]))
    elif cmd == "drag" and len(rest) >= 4:
        steps = int(rest[4]) if len(rest) > 4 else 30
        drag(*(int(v) for v in rest[:4]), steps=steps)
    elif cmd == "key" and len(rest) == 1:
        press_key(rest[0])
    elif cmd == "type" and len(rest) == 1:
        type_text(rest[0])
    elif cmd == "scroll" and len(rest) == 1:
        scroll(int(rest[0]))
    else:
        print(__doc__)
        sys.exit(2)


if __name__ == "__main__":
    main()
