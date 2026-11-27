'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

interface BootState {
  phase: 'booting' | 'running' | 'error';
  message: string;
  frac: number;
  error?: string;
}

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<BootState>({ phase: 'booting', message: 'Starting...', frac: 0 });

  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas) return;

    import('@/game/boot/launcher')
      .then(({ bootGame }) => {
        if (cancelled) return;
        return bootGame(canvas, (msg, frac) => {
          if (!cancelled) setState({ phase: 'booting', message: msg, frac });
        });
      })
      .then(() => {
        if (!cancelled) setState({ phase: 'running', message: '', frac: 1 });
      })
      .catch((err: unknown) => {
        console.error('[boot] failed:', err);
        if (!cancelled) {
          setState({
            phase: 'error',
            message: 'Failed to start',
            frac: 1,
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

      {state.phase === 'booting' && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: '#000',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '14px',
            color: '#dcdcdc',
            fontFamily: 'Segoe UI, Arial, sans-serif',
            zIndex: 10,
            transition: 'opacity 0.4s',
          }}
        >
          <div style={{ fontSize: 28, letterSpacing: 2, color: '#ffd37f', fontWeight: 700 }}>MINDUSTRY</div>
          <div style={{ fontSize: 13, color: '#8aa' }}>v159.7 &middot; Web Port</div>
          <div style={{ width: 280, height: 12, border: '1px solid #454545', background: '#111', padding: 2 }}>
            <div
              style={{
                width: `${Math.round(state.frac * 100)}%`,
                height: '100%',
                background: '#ffd37f',
                transition: 'width 0.15s',
              }}
            />
          </div>
          <div style={{ fontSize: 14 }}>{state.message}...</div>
        </div>
      )}

      {state.phase === 'error' && (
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
            {state.error}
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
