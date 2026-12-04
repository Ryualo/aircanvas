import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import type { Engine } from './Engine';

function download(url: string, name: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function stamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export function exportPNG(engine: Engine) {
  download(engine.exportPNG(), `aircanvas-${stamp()}.png`);
}

export function exportGLTF(engine: Engine, binary: boolean): Promise<void> {
  const exporter = new GLTFExporter();
  return new Promise((resolve, reject) => {
    exporter.parse(
      engine.art,
      (result) => {
        const blob = binary
          ? new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' })
          : new Blob([JSON.stringify(result)], { type: 'model/gltf+json' });
        const url = URL.createObjectURL(blob);
        download(url, `aircanvas-${stamp()}.${binary ? 'glb' : 'gltf'}`);
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        resolve();
      },
      (err) => reject(err),
      { binary, onlyVisible: true },
    );
  });
}
