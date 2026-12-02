"""Validate Java-pipeline sim against a real screenshot, then render our port's default-scale version text through the same pipeline for comparison."""
import freetype
import numpy as np
from PIL import Image
from freetype import raw as raw
import ctypes

L = freetype.get_handle()
face = freetype.Face("/home/z/my-project/public/assets/fonts/font.woff")

FT_LOAD_FORCE_AUTOHINT = 0x20
FT_STROKER_LINECAP_ROUND = 1
FT_STROKER_LINEJOIN_ROUND = 1

def make_stroker(radius_f):
    s = ctypes.c_void_p()
    raw.FT_Stroker_New(L, ctypes.byref(s))
    raw.FT_Stroker_Set(s, ctypes.c_int(int(round(radius_f*64))), FT_STROKER_LINECAP_ROUND, FT_STROKER_LINEJOIN_ROUND, ctypes.c_int(0))
    return s

def render_text(text, px, border_w, spacing=None):
    """Render a string through the exact arc pipeline; return final RGBA arrays (numpy)."""
    face.set_pixel_sizes(0, px)
    stroker = make_stroker(border_w) if border_w > 0 else None
    glyphs = []  # (mainArr, left, top, advance, borderArr, bleft, btop)
    pen = 0
    prev_advance = None
    for ch in text:
        face.load_char(ch, FT_LOAD_FORCE_AUTOHINT)
        slot = face.glyph
        g = face.glyph.get_glyph()
        bm = g.to_bitmap(freetype.FT_RENDER_MODE_NORMAL, None, True)
        W, H = bm.bitmap.width, bm.bitmap.rows
        arr = np.array(bm.bitmap.buffer, dtype=np.uint8).reshape(H, W).copy() if W*H else np.zeros((1,1),np.uint8)
        left, top = bm.left, bm.top
        bord = bl = bt = None
        if stroker:
            g2 = face.glyph.get_glyph()
            raw.FT_Glyph_StrokeBorder(ctypes.byref(g2._FT_Glyph), stroker, 0, 1)
            bm2 = g2.to_bitmap(freetype.FT_RENDER_MODE_NORMAL, None, True)
            W2, H2 = bm2.bitmap.width, bm2.bitmap.rows
            bord = np.array(bm2.bitmap.buffer, dtype=np.uint8).reshape(H2, W2).copy() if W2*H2 else np.zeros((1,1),np.uint8)
            bl, bt = bm2.left, bm2.top
        adv = (slot.advance.x + 63) >> 6  # FreeType.toInt
        glyphs.append((arr, left, top, adv, bord, bl, bt))
        pen += adv
    # build canvas
    W = pen + 40; H = px*3 + 40
    canvas_a = np.zeros((H, W)); canvas_rgb = np.zeros((H, W, 3))
    x = 10
    base = 10 + px + 8
    for (arr, left, top, adv, bord, bl, bt) in glyphs:
        if bord is not None:
            gA = np.zeros((H, W)); gA[base-top:base-top+arr.shape[0], x+left:x+left+arr.shape[1]] = (255.0*(arr/255.0)**1.8)
            bA = np.zeros((H, W)); bA[base-bt:base-bt+bord.shape[0], x+bl:x+bl+bord.shape[1]] = (255.0*(bord/255.0)**1.8)
            aL = gA + (gA + gA*(255-gA)/255)*(0)  # placeholder
            # M over (M over B) twice = (M over M) over B
            dMain = gA + gA*(255-gA)/255
            aL = dMain + bA*(255-dMain)/255
            # rgb: white main over dark(63) border, straight alpha
            dstW = (bA*(255-dMain)/255)
            rgbL = np.zeros((H, W, 3))
            with np.errstate(invalid='ignore'):
                for c in range(3):
                    rgbL[:,:,c] = np.where(aL>0, (255*dMain + 63*dstW)/np.maximum(aL,1e-6), 0)
        else:
            gA = np.zeros((H, W)); gA[base-top:base-top+arr.shape[0], x+left:x+left+arr.shape[1]] = (255.0*(arr/255.0)**1.8)
            aL = gA + gA*(255-gA)/255
            rgbL = np.zeros((H, W, 3)) + 255
        # composite glyph over canvas (straight alpha OVER)
        sa = aL/255.0
        for c in range(3):
            canvas_rgb[:,:,c] = rgbL[:,:,c]*sa + canvas_rgb[:,:,c]*(1-sa)*(1)  # canvas starts black
        canvas_a = aL + canvas_a*(255-aL)/255
        x += adv
    return canvas_a, canvas_rgb

if __name__ == '__main__':
    # 1) validate against screenshot: text ~13px with 1.5px border ("release" from the 1920 shot)
    a, rgb = render_text("release", 13, 1.5)
    img = np.clip(rgb, 0, 255).astype(np.uint8)
    # white text: replace glyph color with white for compare
    out = Image.fromarray(img)
    out.save('sim-release-13px-b1.5.png')
    # print ASCII (luminance)
    g = np.asarray(out.convert('L'))
    ys, xs = np.where(g > 25)
    print("sim release 13px border1.5:", xs.max()-xs.min()+1, 'x', ys.max()-ys.min()+1)
    for y in range(ys.min(), ys.max()+1):
        row = ''
        for x in range(xs.min(), xs.max()+1):
            v = g[y, x]
            row += '#' if v>200 else '+' if v>140 else '.' if v>90 else ',' if v>40 else ' '
        print(row)

    print()
    # 2) default scale: 18px with 2px border
    a, rgb = render_text("release", 18, 2)
    img = np.clip(rgb, 0, 255).astype(np.uint8)
    out = Image.fromarray(img)
    out.save('sim-release-18px-b2.png')
    g = np.asarray(out.convert('L'))
    ys, xs = np.where(g > 25)
    print("sim release 18px border2:", xs.max()-xs.min()+1, 'x', ys.max()-ys.min()+1)
    for y in range(ys.min(), ys.max()+1):
        row = ''
        for x in range(xs.min(), xs.max()+1):
            v = g[y, x]
            row += '#' if v>200 else '+' if v>140 else '.' if v>90 else ',' if v>40 else ' '
        print(row)
