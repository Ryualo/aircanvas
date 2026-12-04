/// <reference lib="webworker" />
// Runs MediaPipe off the main thread so drawing/rendering never stalls.
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

let landmarker: HandLandmarker | null = null;
const ctx = self as unknown as DedicatedWorkerGlobalScope;

async function init(wasm: string, model: string, lowPower: boolean) {
  const fileset = await FilesetResolver.forVisionTasks(wasm, true);
  const opts = (delegate: 'GPU' | 'CPU') => ({
    baseOptions: { modelAssetPath: model, delegate },
    runningMode: 'VIDEO' as const,
    numHands: 2,
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.55,
    minTrackingConfidence: lowPower ? 0.45 : 0.5,
  });
  try {
    landmarker = await HandLandmarker.createFromOptions(fileset, opts('GPU'));
  } catch {
    landmarker = await HandLandmarker.createFromOptions(fileset, opts('CPU'));
  }
}

ctx.onmessage = async (e: MessageEvent) => {
  const m = e.data;
  if (m.type === 'init') {
    try {
      await init(m.wasm, m.model, m.lowPower);
      ctx.postMessage({ type: 'ready' });
    } catch (err) {
      ctx.postMessage({ type: 'error', message: String(err) });
    }
  } else if (m.type === 'frame') {
    const bmp = m.bitmap as ImageBitmap;
    if (!landmarker) return bmp.close();
    try {
      const res = landmarker.detectForVideo(bmp, m.ts);
      const hd = res.handedness?.length ? res.handedness : res.handednesses;
      const hands = res.landmarks.map((landmarks, i) => ({
        landmarks: landmarks.map((p) => ({ x: p.x, y: p.y, z: p.z })),
        label: hd?.[i]?.[0]?.categoryName === 'Left' ? 'Left' : 'Right',
        score: hd?.[i]?.[0]?.score ?? 0.5,
      }));
      ctx.postMessage({ type: 'result', hands, ts: m.ts, aspect: bmp.width / Math.max(1, bmp.height) });
    } catch (err) {
      ctx.postMessage({ type: 'result', hands: [], ts: m.ts, aspect: 4 / 3 });
    } finally {
      bmp.close();
    }
  }
};
