'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

interface BootError {
  message: string;
  error: string;
}

/**
 * Mindustry Web entry — mirrors the desktop launcher: the page is just a black
 * window with the game canvas. The boot/loading animation (LoadRenderer) is
 * rendered on the canvas itself by bootGame.
 *
 * R9-9 (W17-A9 rework): while the game bundle itself downloads/parses (before
 * any JS runs), the page server-renders a static, JS-free pre-boot shell
 * (`#prejs-splash`) that reproduces EXACTLY the LoadRenderer frame at progress
 * 0 — the state the real game is in before its first asset (the "tech" font)
 * finishes loading (mindustry/graphics/LoadRenderer.java):
 *   - black clear (L112);
 *   - center light: Fill.light(w/2, h/2, 20 verts, max(w,h)*0.6,
 *     color.a(0.15) → clear) where color = Pal.accent(#ffd37f).lerp(black,.5)
 *     = #7f693f (L25, L119-124);
 *   - diamond lattice: Draw.color(Pal.accent, black, 0.9) = #19150c,
 *     Lines.stroke(5·s), Lines.poly(x, y, 4, 30·s) at every 60·s grid point
 *     centered on the screen (L121-152) — a rotated-square outline per cell
 *     (Lines.poly(4) = annulus band ≡ mitered rotated-square stroke);
 *   - two center diamonds (viewport space, aspect-1.94 Scaling.fit box,
 *     portrait = fullscreen): rad = min(min(vw,vh)/3.1, min(vw,vh)/2 - 110·s),
 *     rad2 = rad + 110·s, stroke 5·s, color #7f693f (L156-186);
 *   - full-screen black middle band bsize·1.5 = 120·s tall with Lines.rect
 *     top/bottom 5·s edge lines (xspace=10 pushes the verticals off-screen;
 *     NOT rounded corners) (L436-446).
 * No chevrons, no centerpiece, no text: at progress 0 every chevron alpha is
 * clamped to 0 (L448-469) and all text is gated on assets.isLoaded("tech")
 * (L188, L472) — the faithful early frame is STATIC.
 * launcher.ts hides the shell on the first painted LoadRenderer frame (same
 * progress-0 visuals → seamless handoff, no flash).
 */
const SPLASH_STYLE = `
#prejs-splash{
  /* LoadRenderer scale: s = Scl.scl() = 1 on desktop; on mobile the port sets
     Scl.scl = max(round((dpr/1.5)/0.5)*0.5, 1)/dpr — 2/3 on dpr-3 phones (see
     the ladder at the bottom of this stylesheet). */
  --s:1;
  /* color = Pal.accent lerp black 0.5 (Java L25) — #7f693f. */
  --c:#7f693f;
  /* aspect-1.94 viewport (Java L156-167): Scaling.fit, portrait = full screen. */
  --vw:min(100vw,194vh);--vh:min(100vh,calc(100vw/1.94));
  --m:min(var(--vw),var(--vh));
  /* rad/rad2 (Java L176-178). */
  --rad:max(0px,min(calc(var(--m)/3.1),calc(var(--m)/2 - 110px*var(--s))));
  --rad2:calc(var(--rad) + 110px*var(--s));
  position:absolute;inset:0;z-index:10;pointer-events:none;background-color:#000;
  /* lattice tile (60·s) on top of the center light (light is drawn first,
     Java L124; the tile centers one diamond on the screen center, Java L148). */
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='60'%3E%3Crect x='8.7868' y='8.7868' width='42.4264' height='42.4264' transform='rotate(45 30 30)' fill='none' stroke='%2319150c' stroke-width='5'/%3E%3C/svg%3E"),
    radial-gradient(circle 60vmax at 50% 50%,rgba(127,105,63,.15) 0,rgba(127,105,63,0) 100%);
  background-repeat:repeat,no-repeat;
  background-size:calc(60px*var(--s)) calc(60px*var(--s)),100% 100%;
  background-position:center,center;
}
@media (orientation:portrait){#prejs-splash{--vw:100vw;--vh:100vh;}}
/* Mobile scale ladder — Scl.scl = max(round((dpr/1.5)/0.5)*0.5, 1)/dpr
   (game/mindustry/core/vars.ts L466-468, the arc Scl.java mobile branch in
   CSS-px space). The game goes mobile on (pointer:coarse) / mobile UA /
   ?device=mobile; CSS can only see the pointer, so the ladder keys on
   (pointer:coarse) (device emulation also reports coarse) and the device
   pixel ratio via resolution queries. Default 0.667 = dpr 1.5/2.25/3 (the
   most common phones); the bands below pin the exact value at other real
   device dprs so the static splash scales identically to the canvas
   LoadRenderer that takes over (no scale jump at the handoff). */
@media (pointer:coarse){#prejs-splash{--s:0.667;}}
@media (pointer:coarse) and (max-resolution:1.03dppx){#prejs-splash{--s:1;}}
@media (pointer:coarse) and (min-resolution:1.97dppx) and (max-resolution:2.03dppx){#prejs-splash{--s:0.75;}}
@media (pointer:coarse) and (min-resolution:2.47dppx) and (max-resolution:2.53dppx){#prejs-splash{--s:0.6;}}
@media (pointer:coarse) and (min-resolution:2.59dppx) and (max-resolution:2.66dppx){#prejs-splash{--s:0.762;}}
@media (pointer:coarse) and (min-resolution:2.72dppx) and (max-resolution:2.78dppx){#prejs-splash{--s:0.727;}}
@media (pointer:coarse) and (min-resolution:3.47dppx) and (max-resolution:3.53dppx){#prejs-splash{--s:0.714;}}
@media (pointer:coarse) and (min-resolution:3.97dppx) and (max-resolution:4.03dppx){#prejs-splash{--s:0.625;}}
/* Lines.poly(w/2,h/2,4,rad)/rad2 — rotated squares, stroke 5·s (border sits
   inside the box, so the side = rad·√2 + stroke). */
.prejs-rad,.prejs-rad2{position:absolute;left:50%;top:50%;box-sizing:border-box;
  transform:translate(-50%,-50%) rotate(45deg);border:calc(5px*var(--s)) solid var(--c);}
.prejs-rad{width:calc(var(--rad)*1.41421 + 5px*var(--s));height:calc(var(--rad)*1.41421 + 5px*var(--s));}
.prejs-rad2{width:calc(var(--rad2)*1.41421 + 5px*var(--s));height:calc(var(--rad2)*1.41421 + 5px*var(--s));}
/* Middle band: Fill.rect black, bsize·barScale = 120·s tall, Lines.rect edges. */
.prejs-band{position:absolute;left:0;right:0;top:50%;height:calc(120px*var(--s));
  transform:translateY(-50%);box-sizing:border-box;background:#000;
  border-top:calc(5px*var(--s)) solid var(--c);border-bottom:calc(5px*var(--s)) solid var(--c);}
`;

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<BootError | null>(null);

  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas) return;

    import('@/game/boot/launcher')
      .then(({ bootGame }) => {
        if (cancelled) return;
        return bootGame(canvas);
      })
      .catch((err: unknown) => {
        console.error('[boot] failed:', err);
        if (!cancelled) {
          setError({
            message: 'Failed to start',
            error: err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err),
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const reload = useCallback(() => window.location.reload(), []);

  return (
    <main style={{ position: 'fixed', inset: 0, background: '#000', overflow: 'hidden' }}>
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          touchAction: 'none',
          outline: 'none',
        }}
        tabIndex={0}
      />

      {/* R9-9 (W17-A9): static pre-JS boot shell — server-rendered, no JS/fonts
          needed. Exact LoadRenderer progress-0 frame (see SPLASH_STYLE header);
          hidden by launcher.ts once the canvas LoadRenderer paints (see
          dismissPreJsSplash). Pure presentational markup; never re-rendered. */}
      <div id="prejs-splash" aria-hidden="true">
        {/* style tags are fine in the body; React renders this verbatim on the
            server so the CSS paints with the first frame, before any JS. */}
        <style dangerouslySetInnerHTML={{ __html: SPLASH_STYLE }} />
        {/* the two center diamonds (under the band, which cuts them — Java
            draws the diamonds in the viewport pass, the band after it) */}
        <div className="prejs-rad" />
        <div className="prejs-rad2" />
        <div className="prejs-band" />
      </div>

      {error && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(0,0,0,0.92)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '12px',
            color: '#ff9c8a',
            fontFamily: 'Consolas, monospace',
            zIndex: 30,
            padding: 24,
          }}
        >
          <div style={{ fontSize: 20, fontWeight: 700 }}>[scarlet]Boot failed[]</div>
          <pre
            style={{
              maxWidth: '80%',
              maxHeight: '50vh',
              overflow: 'auto',
              background: '#100c0c',
              padding: 14,
              borderRadius: 6,
              border: '1px solid #5a2b23',
              fontSize: 12,
              whiteSpace: 'pre-wrap',
            }}
          >
            {error.error}
          </pre>
          <button
            onClick={reload}
            style={{
              background: '#2b2b2b',
              color: '#ffd37f',
              border: '1px solid #565656',
              borderRadius: 6,
              padding: '8px 22px',
              fontSize: 15,
              cursor: 'pointer',
            }}
          >
            Retry
          </button>
        </div>
      )}
    </main>
  );
}
