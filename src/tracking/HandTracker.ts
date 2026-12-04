import type { HandLandmarker, NormalizedLandmark } from '@mediapipe/tasks-vision';

export interface RawHand {
  landmarks: NormalizedLandmark[];
  label: 'Left' | 'Right';
  score: number;
}

export type TrackerListener = (hands: RawHand[], time: number, videoAspect: number) => void;

const WASM_PATH = `${import.meta.env.BASE_URL}mediapipe/wasm`;
const WASM_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export class TrackerError extends Error {}

const absolute = (path: string) => new URL(path, location.href).href;

let landmarkerPromise: Promise<HandLandmarker> | null = null;

async function createLandmarker(): Promise<HandLandmarker> {
  // Loaded on demand so the drawing workspace opens instantly.
  const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
  let fileset;
  try {
    fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
  } catch {
    fileset = await FilesetResolver.forVisionTasks(WASM_CDN);
  }
  const opts = (delegate: 'GPU' | 'CPU') => ({
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: 'VIDEO' as const,
    numHands: 2,
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.55,
    minTrackingConfidence: 0.5,
  });
  try {
    return await HandLandmarker.createFromOptions(fileset, opts('GPU'));
  } catch (e) {
    console.warn('[tracker] GPU delegate unavailable, using CPU', e);
    return HandLandmarker.createFromOptions(fileset, opts('CPU'));
  }
}

function loadLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = createLandmarker().catch((e) => {
      landmarkerPromise = null;
      throw e;
    });
  }
  return landmarkerPromise;
}

function describeCameraError(e: unknown): string {
  const name = (e as DOMException)?.name;
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera access was blocked. Allow camera permission for this site in your browser settings, then try again.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found. Connect a webcam and try again.';
    case 'NotReadableError':
    case 'AbortError':
      return 'The camera is busy in another app or tab. Close it and try again.';
    default:
      return 'Could not start the camera.';
  }
}

/**
 * Webcam → MediaPipe HandLandmarker, fully in the browser.
 * The video element is never attached to the page: the feed is not shown.
 */
export class HandTracker {
  private video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private landmarker: HandLandmarker | null = null;
  private running = false;
  private lastVideoTime = -1;
  private lastTs = 0;
  private frameHandle = 0;
  private worker: Worker | null = null;
  private busy = false;
  private minInterval = 1000 / 30;
  onLost: ((msg: string) => void) | null = null;

  constructor(private listener: TrackerListener, private lowPower = false) {
    this.minInterval = lowPower ? 1000 / 20 : 1000 / 30;
  }

  /** Try to run detection in a worker; resolves false if unsupported. */
  private startWorker(): Promise<boolean> {
    if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined' || typeof OffscreenCanvas === 'undefined') {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      let w: Worker;
      try {
        w = new Worker(new URL('./handWorker.ts', import.meta.url), { type: 'module' });
      } catch {
        return resolve(false);
      }
      const timer = setTimeout(() => {
        w.terminate();
        resolve(false);
      }, 30000);
      w.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'ready') {
          clearTimeout(timer);
          this.worker = w;
          w.onmessage = (ev) => {
            const r = ev.data;
            if (r.type !== 'result') return;
            this.busy = false;
            if (this.running) this.listener(r.hands, r.ts, r.aspect);
          };
          resolve(true);
        } else if (m.type === 'error') {
          clearTimeout(timer);
          console.warn('[tracker] worker failed, using main thread', m.message);
          w.terminate();
          resolve(false);
        }
      };
      w.onerror = () => {
        clearTimeout(timer);
        w.terminate();
        resolve(false);
      };
      w.postMessage({ type: 'init', wasm: absolute(WASM_PATH), model: MODEL_URL, lowPower: this.lowPower });
    });
  }

  get usingWorker() {
    return !!this.worker;
  }

  async start(onPhase?: (phase: 'loading' | 'starting') => void) {
    if (!window.isSecureContext) throw new TrackerError('Hand tracking needs a secure (HTTPS) connection.');
    if (!navigator.mediaDevices?.getUserMedia) throw new TrackerError('This browser does not support camera access.');

    onPhase?.('starting');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: this.lowPower ? 424 : 640 },
          height: { ideal: this.lowPower ? 240 : 480 },
          frameRate: { ideal: 30, max: 30 },
        },
      });
    } catch (e) {
      throw new TrackerError(describeCameraError(e));
    }

    onPhase?.('loading');
    try {
      if (!(await this.startWorker())) this.landmarker = await loadLandmarker();
    } catch (e) {
      this.stopStream();
      console.error(e);
      throw new TrackerError('Could not load the hand-tracking model. Check your internet connection and try again.');
    }

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.srcObject = this.stream;
    this.video = video;
    try {
      await video.play();
    } catch (e) {
      this.stopStream();
      throw new TrackerError(describeCameraError(e));
    }
    this.stream.getVideoTracks().forEach((t) =>
      t.addEventListener('ended', () => {
        if (this.running) {
          this.stop();
          this.onLost?.('The camera was disconnected.');
        }
      }),
    );
    this.running = true;
    this.schedule();
  }

  private schedule() {
    if (!this.running || !this.video) return;
    const v = this.video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
    };
    if (v.requestVideoFrameCallback) this.frameHandle = v.requestVideoFrameCallback(() => this.tick());
    else this.frameHandle = requestAnimationFrame(() => this.tick());
  }

  private tick() {
    if (!this.running || !this.video) return;
    const v = this.video;
    const now = performance.now();
    if (this.worker) {
      // Frame-dropping pump: only one frame in flight, capped rate.
      if (!this.busy && v.readyState >= 2 && v.currentTime !== this.lastVideoTime && now - this.lastTs >= this.minInterval - 2) {
        this.lastVideoTime = v.currentTime;
        const ts = Math.max(this.lastTs + 1, now);
        this.lastTs = ts;
        this.busy = true;
        createImageBitmap(v)
          .then((bitmap) => {
            if (!this.worker) return bitmap.close();
            this.worker.postMessage({ type: 'frame', bitmap, ts }, [bitmap]);
          })
          .catch(() => (this.busy = false));
      }
      this.schedule();
      return;
    }
    if (!this.landmarker) return;
    if (v.readyState >= 2 && v.currentTime !== this.lastVideoTime && now - this.lastTs >= this.minInterval - 2) {
      this.lastVideoTime = v.currentTime;
      const ts = Math.max(this.lastTs + 1, now);
      this.lastTs = ts;
      try {
        const res = this.landmarker.detectForVideo(v, ts);
        const hd = res.handedness?.length ? res.handedness : res.handednesses;
        const hands: RawHand[] = res.landmarks.map((landmarks, i) => ({
          landmarks,
          label: (hd?.[i]?.[0]?.categoryName === 'Left' ? 'Left' : 'Right') as RawHand['label'],
          score: hd?.[i]?.[0]?.score ?? 0.5,
        }));
        this.listener(hands, ts, v.videoWidth / Math.max(1, v.videoHeight));
      } catch (e) {
        console.warn('[tracker] detect failed', e);
      }
    }
    this.schedule();
  }

  private stopStream() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.frameHandle);
    this.worker?.terminate();
    this.worker = null;
    this.busy = false;
    this.stopStream();
    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
    }
    this.video = null;
  }
}
