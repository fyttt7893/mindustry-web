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
 * R9-9: while the game bundle itself downloads/parses (before any JS runs),
 * the page used to be blank. This component server-renders a static, JS-free
 * pre-boot splash (`#prejs-splash`) that paints with the very first frame:
 * vanilla-LoadRenderer-flavored — pure black background with the dim diamond
 * matrix, the centered `logo` sprite, the black center band with skewed
 * Pal.accent bars (indeterminate CSS animation in place of the progress-driven
 * Fill.rects) + rotated-square centerpiece, and the `<release  159.7>` caption
 * (mindustry.graphics.LoadRenderer.draw: color = Pal.accent.lerp(black, 0.5) =
 * #7f693f, matrix = Pal.accent.lerp(black, 0.9), bsize*1.5 band, square(45°)).
 * launcher.ts hides it on the first painted LoadRenderer frame (seamless
 * handoff, no double splash).
 */
const SPLASH_STYLE = `
#prejs-splash{position:absolute;inset:0;z-index:10;background-color:#000;pointer-events:none;
  background-image:radial-gradient(circle at 50% 50%,rgba(127,105,63,.15),rgba(127,105,63,0) 60%),
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='60'%3E%3Crect x='8.8' y='8.8' width='42.4' height='42.4' fill='none' stroke='%231a150d' stroke-width='5'/%3E%3C/svg%3E");}
.prejs-logo{position:absolute;left:50%;top:34%;transform:translate(-50%,-50%);
  width:clamp(260px,56vw,600px);height:auto;}
.prejs-band{position:absolute;left:0;right:0;top:50%;height:120px;transform:translateY(-50%);
  background:#000;border-top:5px solid #7f693f;border-bottom:5px solid #7f693f;overflow:hidden;}
.prejs-flow{position:absolute;top:0;bottom:0;left:0;right:0;
  background:repeating-linear-gradient(135deg,#7f693f 0 36px,transparent 36px 160px);
  animation:prejs-slide 1.4s linear infinite;
  -webkit-mask-image:linear-gradient(90deg,transparent,#000 18%,#000 82%,transparent);
  mask-image:linear-gradient(90deg,transparent,#000 18%,#000 82%,transparent);}
@keyframes prejs-slide{from{background-position:0 0;}to{background-position:160px 0;}}
.prejs-diamond{position:absolute;left:50%;top:50%;width:38px;height:38px;background:#7f693f;
  transform:translate(-50%,-50%) rotate(45deg);}
.prejs-version{position:absolute;left:50%;top:50%;transform:translate(-50%,calc(-50% - 112px));
  color:#7f693f;font:600 15px/1 ui-monospace,'Cascadia Mono',Consolas,monospace;letter-spacing:2px;
  white-space:nowrap;}
@media (prefers-reduced-motion:reduce){.prejs-flow{animation:none;}}
@media (max-height:560px){.prejs-band{height:84px;}.prejs-version{transform:translate(-50%,calc(-50% - 92px));}}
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

      {/* R9-9: static pre-JS boot splash — server-rendered, no JS/fonts needed.
          Hidden by launcher.ts once the canvas LoadRenderer paints (see
          dismissPreJsSplash). Pure presentational markup; never re-rendered. */}
      <div id="prejs-splash" aria-hidden="true">
        {/* style tags are fine in the body; React renders this verbatim on the
            server so the CSS paints with the first frame, before any JS. */}
        <style dangerouslySetInnerHTML={{ __html: SPLASH_STYLE }} />
        {/* the game's own wordmark sprite (atlas region "logo", 768x107) */}
        <img className="prejs-logo" src="/assets/sprites/logo.png" alt="" width={768} height={107} />
        <div className="prejs-band">
          <div className="prejs-flow" />
          <div className="prejs-diamond" />
        </div>
        {/* LoadRenderer.java L482: red + "[[[[ " + key + " ]]\n" + orange + "<" +
            Version.modifier + "  " + Version.buildString() + ">" */}
        <div className="prejs-version">{'<release\u00a0\u00a0159.7>'}</div>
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
