# AirCanvas

Draw in the air with your hands. 2D and 3D share **one workspace**: the 2D/3D toggle only changes the camera's perspective, so nothing you draw is lost.

Everything runs in the browser. Webcam frames go straight to MediaPipe on your device and are never shown, stored or uploaded.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
```

Deploy on Netlify: connect the repo (`netlify.toml` is included) or drag `dist/` into Netlify Drop. Camera access needs HTTPS or localhost.

## Gestures

| Hand  | Gesture                       | Action                                     |
|-------|-------------------------------|--------------------------------------------|
| Right | Thumb + index pinch           | Use the selected tool (draw, erase, shape, grab) |
| Right | Index + middle held together  | Erase                                      |
| Right | Fist                          | Move (pan) the canvas                      |
| Right | Open palm                     | Pause                                      |
| Either | Point at a button and hold   | Click it (or pinch while pointing to click at once) |
| Either | Point at a slider and hold   | The slider follows your fingertip until you move off it |
| Left  | Pinch + drag                  | Rotate the 3D workspace ("grab the world") |
| Left  | Fist, move up / down          | Zoom in / out                              |
| Left  | Open hand                     | Rest (does nothing)                        |

You can use the whole interface without a mouse: point at any button with either index finger and a ring fills; when it's full, the button clicks. You can turn this off in Settings ("Hover to click"). Both hands work at the same time. While your right hand grabs an object with the Select tool, your left hand rotates (pinch + drag) or scales (fist up/down) that object instead of the workspace. In 3D, push your hand toward the camera or pull it back while pinching to draw in depth (you can turn this off in Settings).

**Mouse / touch:** left-drag uses the tool · right-drag rotates (3D) or pans (2D) · middle or Space+drag pans · wheel zooms · on touch, one finger draws and two fingers navigate.
**Keys:** `B` draw · `E` erase · `V` select · `G`/`1` `2` `3` shapes · `W` `A` `S` `D` or arrow keys move the canvas (`Shift` = faster) · `[` `]` size · `Tab` 2D/3D · `H` hand tracking · `Ctrl+Z` / `Ctrl+Shift+Z` undo/redo · `Del` delete selection · `0` reset view.

## Performance

- Hand detection runs in a Web Worker, so drawing and rendering never wait for the model. Only one frame is processed at a time, and frames are dropped when the device can't keep up. If workers aren't supported, it falls back to the main thread.
- Low-power mode switches on automatically on phones and devices with 4 or fewer CPU cores or 4 GB or less RAM, and you can toggle it in Settings. It renders at 1× resolution, turns glow off, uses lighter geometry, and runs the camera at a lower resolution and 20 fps.
- Render resolution adjusts itself: it drops when frames are slow and comes back up when there's headroom.
- While you draw, only the tail of the stroke is rebuilt, so long strokes stay cheap.

## Architecture

```
src/
  engine/      Three.js workspace (no React)
    Engine.ts      scene, bloom pipeline, document → scene sync, picking, PNG export
    CameraRig.ts   damped orbit camera; 2D = locked front view with a narrow-FOV dolly zoom
    tools.ts       input sessions: stroke, erase (splits strokes), shape placement, select/move
    builders.ts    tube strokes, shape meshes + glowing wireframes
    ops.ts         selection operations · export.ts: PNG / GLB / glTF
  tracking/    MediaPipe hand tracking
    HandTracker.ts       webcam + HandLandmarker (VIDEO mode, 2 hands, GPU → CPU fallback)
    gestures.ts          scale-invariant pose features, hysteresis classifier, frame stabilizer
    GestureController.ts per-hand One Euro filtering, hand assignment, gesture → action
    overlay.ts           skeleton, fingertips, cursor and gesture label (no camera pixels)
  input/PointerInput.ts  mouse, pen and touch
  state/       zustand stores: doc.ts (artwork + undo/redo), store.ts (UI/settings), persist.ts (IndexedDB)
  components/  React UI
```

The artwork is a list of immutable items (strokes and shapes, each with a transform). Each undo snapshot is just an array of references to those items. The same items are rendered in both views, saved to IndexedDB and exported to glTF.
