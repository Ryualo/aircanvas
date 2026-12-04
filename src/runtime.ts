import { Engine } from './engine/Engine';
import { PointerInput } from './input/PointerInput';
import { docStore } from './state/doc';
import { app, appStore, toast } from './state/store';
import { GestureController } from './tracking/GestureController';
import { HandTracker, TrackerError } from './tracking/HandTracker';
import { Overlay } from './tracking/overlay';

/**
 * Wires the engine, overlay, pointer input and hand tracking together.
 * A single workspace instance lives for the page lifetime.
 */
interface Runtime {
  engine: Engine;
  overlay: Overlay;
  input: PointerInput;
  controller: GestureController;
  tracker: HandTracker | null;
  dispose(): void;
}

let rt: Runtime | null = null;

export function getEngine() {
  return rt?.engine ?? null;
}

export function mountWorkspace(container: HTMLElement, overlayCanvas: HTMLCanvasElement): () => void {
  const engine = new Engine(container);
  const overlay = new Overlay(overlayCanvas);
  const input = new PointerInput(engine, container, overlay);
  const controller = new GestureController(engine, overlay);

  const s = app.get();
  engine.setLowPower(s.lowPower);
  engine.rig.setMode(s.mode, true);
  overlay.lowPower = s.lowPower;
  engine.setGlow(s.glow);
  engine.setGrid(s.grid);
  engine.sync(docStore.getState().items);

  const resize = () => {
    engine.resize();
    overlay.resize(engine.width, engine.height);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  const unDoc = docStore.subscribe((st, prev) => {
    if (st.items !== prev.items) engine.sync(st.items);
  });
  const unApp = appStore.subscribe((st, prev) => {
    if (st.mode !== prev.mode) engine.setMode(st.mode);
    if (st.glow !== prev.glow) engine.setGlow(st.glow);
    if (st.lowPower !== prev.lowPower) {
      engine.setLowPower(st.lowPower);
      overlay.lowPower = st.lowPower;
    }
    if (st.grid !== prev.grid) engine.setGrid(st.grid);
    if (st.selectedId !== prev.selectedId) engine.setSelected(st.selectedId);
    if (st.selectedId && !docStore.getState().items.some((i) => i.id === st.selectedId)) app.set({ selectedId: null });
    if (st.tool !== prev.tool) overlay.setMouse(null);
  });
  // Drop selection if undo/redo removed the selected item.
  const unSel = docStore.subscribe((st) => {
    const sel = app.get().selectedId;
    if (sel && !st.items.some((i) => i.id === sel)) app.set({ selectedId: null });
  });

  rt = {
    engine,
    overlay,
    input,
    controller,
    tracker: null,
    dispose() {
      stopTracking();
      ro.disconnect();
      unDoc();
      unApp();
      unSel();
      input.dispose();
      overlay.dispose();
      engine.dispose();
    },
  };
  if (import.meta.env.DEV) {
    // Test hook: feed synthetic landmarks through the real gesture pipeline.
    (window as unknown as Record<string, unknown>).__aircanvas = {
      engine,
      feed: (hands: Parameters<GestureController['handle']>[0], t: number) => controller.handle(hands, t, 4 / 3),
    };
  }
  const mine = rt;
  return () => {
    mine.dispose();
    if (rt === mine) rt = null;
  };
}

export async function startTracking() {
  if (!rt || rt.tracker) return;
  const r = rt;
  app.set({ tracking: 'starting', trackingError: null });
  const tracker = new HandTracker((hands, t, aspect) => r.controller.handle(hands, t, aspect), app.get().lowPower);
  tracker.onLost = (msg) => {
    r.tracker = null;
    r.controller.reset();
    app.set({ tracking: 'error', trackingError: msg });
  };
  r.tracker = tracker;
  try {
    await tracker.start((phase) => app.set({ tracking: phase }));
    if (r.tracker !== tracker) return tracker.stop(); // stopped while starting
    app.set({ tracking: 'running' });
    console.info(`[tracker] running ${tracker.usingWorker ? 'in a worker' : 'on the main thread'}`);
    toast('Hand tracking on — pinch with your right hand to draw');
  } catch (e) {
    tracker.stop();
    if (r.tracker === tracker) r.tracker = null;
    const msg = e instanceof TrackerError ? e.message : 'Hand tracking failed to start.';
    console.error(e);
    app.set({ tracking: 'error', trackingError: msg });
  }
}

export function stopTracking() {
  if (!rt) return;
  rt.tracker?.stop();
  rt.tracker = null;
  rt.controller.reset();
  app.set({ tracking: 'off' });
}
