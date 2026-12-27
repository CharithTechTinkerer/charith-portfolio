import * as THREE from './three.js';

// The portrait standing in the scene. A studio photo is lit softly from the front; here it has to look
// lit by one hard sun from the side. The cut-out's own outline gives a rough idea of form (a shape swells
// towards its middle), and that is enough to shade one side, drop the other into shadow and put a hard
// edge of light where the outline faces the sun. The photo's pixels are only ever dimmed or brightened.

/** Separable box blur, run twice for a smooth falloff. */
function blur(src, w, h, r) {
  let a = src;
  for (let pass = 0; pass < 2; pass++) {
    const tmp = new Float32Array(w * h);
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      let sum = 0;
      for (let x = -r; x <= r; x++) sum += a[y * w + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        tmp[y * w + x] = sum / (2 * r + 1);
        sum += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let y = -r; y <= r; y++) sum += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = sum / (2 * r + 1);
        sum += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
    a = out;
  }
  return a;
}

/** From the photo's outline: which way each part faces (RG) and how deep inside the figure it is (B). */
function shapeTexture(img) {
  const w = 200;
  const h = Math.round((w * img.naturalHeight) / img.naturalWidth);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const alpha = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) alpha[i] = px[i * 4 + 3] / 255;
  const fine = blur(alpha, w, h, 3);
  const mid = blur(alpha, w, h, 9);
  const broad = blur(alpha, w, h, 22);
  const height = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) height[i] = 0.2 * fine[i] + 0.35 * mid[i] + 0.45 * broad[i];
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = height[y * w + Math.min(w - 1, x + 1)] - height[y * w + Math.max(0, x - 1)];
      const dy = height[Math.min(h - 1, y + 1) * w + x] - height[Math.max(0, y - 1) * w + x];
      // Rows are written bottom-up so that v = 0 is the photo's bottom edge.
      const o = ((h - 1 - y) * w + x) * 4;
      data[o] = Math.max(0, Math.min(255, (-dx * 9 * 0.5 + 0.5) * 255));
      data[o + 1] = Math.max(0, Math.min(255, (dy * 9 * 0.5 + 0.5) * 255));
      data[o + 2] = height[y * w + x] * 255;
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const FRAGMENT = /* glsl */ `
uniform sampler2D uPhoto;
uniform sampler2D uShape;
uniform vec2 uLight;
uniform float uKey;
uniform float uFill;
uniform float uRim;
uniform float uFade;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  vec4 px = texture2D(uPhoto, vUv);
  if (px.a < 0.004) discard;
  vec3 shape = texture2D(uShape, vUv).rgb;
  vec2 slope = shape.rg * 2.0 - 1.0;
  vec3 N = normalize(vec3(slope * 2.4, 1.0));
  vec3 L = normalize(vec3(uLight, 0.5));
  float lit = smoothstep(-0.3, 0.62, dot(N, L));

  vec3 c = px.rgb;
  float luma = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(luma), c, 0.95);
  c = pow(c, vec3(1.1));
  vec3 col = c * (uFill + uKey * lit);

  // A hard edge of light where the outline faces the sun.
  float edge = clamp((1.0 - shape.b) * 1.7, 0.0, 1.0);
  float facing = smoothstep(0.15, 0.85, dot(normalize(slope + vec2(0.0001)), normalize(uLight)));
  col += vec3(1.0, 0.95, 0.88) * edge * edge * facing * uRim * (0.35 + 0.65 * luma);

  // The lower body falls away into shadow instead of ending at the edge of the photo.
  float rise = smoothstep(0.0, uFade, vUv.y);
  gl_FragColor = vec4(col * rise * px.a * uOpacity, px.a * uOpacity);
}`;

export function createFigure(img) {
  const photo = new THREE.Texture(img);
  photo.colorSpace = THREE.NoColorSpace; // graded in display space, exactly as photographed
  photo.minFilter = THREE.LinearMipmapLinearFilter;
  photo.generateMipmaps = true;
  photo.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uPhoto: { value: photo },
      uShape: { value: shapeTexture(img) },
      uLight: { value: new THREE.Vector2(-1, 0.2) },
      uKey: { value: 1.12 },
      uFill: { value: 0.1 },
      uRim: { value: 0.9 },
      uFade: { value: 0.2 },
      uOpacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = modelMatrix * vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    premultipliedAlpha: true,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  const aspect = img.naturalWidth / img.naturalHeight;
  const centre = new THREE.Vector2();

  return {
    mesh,
    material,
    /**
     * Places the figure in the frame. `height` is a fraction of the viewport height, `x` is where its
     * centre sits across the frame (0 left, 1 right), `bottom` how far its lower edge is below the frame.
     */
    place(view, { height, x, bottom = 0 }) {
      const h = height * 2;
      const w = (h * aspect) / view.aspect;
      centre.set(x * 2 - 1, -1 - bottom * 2 + h / 2);
      mesh.scale.set(w, h, 1);
      mesh.position.set(centre.x, centre.y, 0);
      return centre;
    },
    /** Points the light at the sun's place on screen (frame units, as in `place`). */
    lightFrom(sunX, sunY, view) {
      const dx = (sunX - centre.x) * view.aspect;
      const dy = sunY - (centre.y + mesh.scale.y * 0.22);
      const len = Math.hypot(dx, dy) || 1;
      material.uniforms.uLight.value.set(dx / len, dy / len);
    },
  };
}
