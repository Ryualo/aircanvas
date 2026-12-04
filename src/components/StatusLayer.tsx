import { Hand, RotateCcw, X } from 'lucide-react';
import { app, useApp } from '../state/store';
import { useDoc } from '../state/doc';
import { startTracking } from '../runtime';

/** Toasts, tracking errors and the first-run hint. */
export function StatusLayer() {
  const toastMsg = useApp((s) => s.toast);
  const tracking = useApp((s) => s.tracking);
  const error = useApp((s) => s.trackingError);
  const empty = useDoc((s) => s.items.length === 0);
  const hydrated = useApp((s) => s.hydrated);

  return (
    <>
      {tracking === 'error' && error && (
        <div className="alert panel" role="alert">
          <div className="alert-text">
            <strong>Hand tracking unavailable</strong>
            <span>{error}</span>
          </div>
          <button type="button" className="menu-btn" onClick={() => startTracking()}>
            <RotateCcw size={16} /> Retry
          </button>
          <button type="button" className="icon-btn small" aria-label="Dismiss" onClick={() => app.set({ tracking: 'off', trackingError: null })}>
            <X size={16} />
          </button>
        </div>
      )}
      {hydrated && empty && tracking !== 'error' && (
        <div className="empty-hint">
          <p>Drag to draw. Or turn on the camera and pinch in the air.</p>
          {tracking === 'off' && (
            <button type="button" className="cta" onClick={() => startTracking()}>
              <Hand size={15} /> Use hand tracking
            </button>
          )}
        </div>
      )}
      {toastMsg && (
        <div key={toastMsg.id} className="toast" role="status">
          {toastMsg.text}
        </div>
      )}
    </>
  );
}
