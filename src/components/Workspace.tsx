import { useEffect, useRef } from 'react';
import { mountWorkspace } from '../runtime';
import { useApp } from '../state/store';

export function Workspace() {
  const hostRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const tool = useApp((s) => s.tool);

  useEffect(() => {
    if (!hostRef.current || !overlayRef.current) return;
    return mountWorkspace(hostRef.current, overlayRef.current);
  }, []);

  return (
    <div className="workspace">
      <div ref={hostRef} className={`gl-host tool-${tool}`} />
      <canvas ref={overlayRef} className="overlay" aria-hidden />
      <div className="vignette" aria-hidden />
    </div>
  );
}
