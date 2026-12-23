import freetype
import numpy as np

L = freetype.get_handle()
face = freetype.Face("/home/z/my-project/public/assets/fonts/font.woff")
face.set_pixel_sizes(0, 18)

FT_LOAD_FORCE_AUTOHINT = 0x20
FT_STROKER_LINECAP_ROUND = 1
FT_STROKER_LINEJOIN_ROUND = 1

from freetype import raw as raw
import ctypes
stroker = ctypes.c_void_p()
raw.FT_Stroker_New(L, ctypes.byref(stroker))
raw.FT_Stroker_Set(stroker, ctypes.c_int(2*64), FT_STROKER_LINECAP_ROUND, FT_STROKER_LINEJOIN_ROUND, ctypes.c_int(0))

def get_pixmap(ch, border):
    face.load_char(ch, FT_LOAD_FORCE_AUTOHINT)
    g = face.glyph.get_glyph()
    if border:
        raw.FT_Glyph_StrokeBorder(ctypes.byref(g._FT_Glyph), stroker, 0, 1)
    bm = g.to_bitmap(freetype.FT_RENDER_MODE_NORMAL, None, True)
    W, H = bm.bitmap.width, bm.bitmap.rows
    arr = np.array(bm.bitmap.buffer, dtype=np.uint8).reshape(H, W).copy() if W*H else np.zeros((1,1),np.uint8)
    return arr, bm.left, bm.top

def gamma(a):
    return (255.0*(a/255.0)**1.8).astype(np.float64)

def over(sa, da):
    return sa + da*(255.0-sa)/255.0

for ch in ['0','e','a','g']:
    main, ml, mt = get_pixmap(ch, False)
    bord, bl, bt = get_pixmap(ch, True)
    offx = ml - bl; offy = -(mt - bt)
    H = max(bord.shape[0], main.shape[0]+abs(offy))+8; W = max(bord.shape[1], main.shape[1]+abs(offx))+8
    ox = max(0, offx)+2; oy = max(0, offy)+2
    bA = np.zeros((H, W)); bA[2:2+bord.shape[0], 2:2+bord.shape[1]] = gamma(bord)
    gA = np.zeros((H, W)); gA[oy:oy+main.shape[0], ox:ox+main.shape[1]] = gamma(main)
    aL = over(gA, over(gA, bA))
    ys, xs = np.where(aL > 20)
    x0,x1,y0,y1 = xs.min(), xs.max(), ys.min(), ys.max()
    lines = []
    for y in range(y0, y1+1):
        row = ""
        for x in range(x0, x1+1):
            v = aL[y, x]
            row += '#' if v>200 else '+' if v>120 else '.' if v>60 else ',' if v>20 else ' '
        lines.append(row)
    print("== %s EXACT JAVA %dx%d (main %dx%d left=%d top=%d, border %dx%d left=%d top=%d) ==" % (ch, x1-x0+1, y1-y0+1, main.shape[1], main.shape[0], ml, mt, bord.shape[1], bord.shape[0], bl, bt))
    print("\n".join(lines))
