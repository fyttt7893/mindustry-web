'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

interface BootError {
  message: string;
  error: string;
}

/**
 * Mindustry Web entry — mirrors the desktop launcher: the page is just a black
 * window with the game canvas. The boot/loading animation (LoadRenderer) is
 * rendered on the canvas itself by bootGame; no HTML overlay.
 */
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
            zIndex: 20,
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
