import { Color, DoubleSide, Mesh, PlaneGeometry, ShaderMaterial } from 'three';

/** Infinite-looking, distance-faded shader grid. axis 'xz' = floor, 'xy' = back plane. */
export function createGrid(axis: 'xz' | 'xy', size = 120) {
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      uColor: { value: new Color('#7d7d88') },
      uOpacity: { value: 0 },
      uFade: { value: 26 },
      uCenter: { value: [0, 0] },
    },
    vertexShader: /* glsl */ `
      varying vec2 vCoord;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vCoord = ${axis === 'xz' ? 'w.xz' : 'w.xy'};
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uFade;
      uniform vec2 uCenter;
      varying vec2 vCoord;
      float gridLine(vec2 c, float scale) {
        vec2 p = c / scale;
        vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p);
        return 1.0 - min(min(g.x, g.y), 1.0);
      }
      void main() {
        float minor = gridLine(vCoord, 1.0) * 0.45;
        float major = gridLine(vCoord, 5.0);
        float d = length(vCoord - uCenter);
        float fade = 1.0 - smoothstep(uFade * 0.25, uFade, d);
        float a = max(minor, major) * uOpacity * fade;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
  });
  const geo = new PlaneGeometry(size, size);
  if (axis === 'xz') geo.rotateX(-Math.PI / 2);
  const mesh = new Mesh(geo, mat);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return { mesh, mat };
}
