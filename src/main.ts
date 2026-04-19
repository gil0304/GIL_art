import "./style.css";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

type GlyphTextureData = {
  texture: THREE.CanvasTexture;
  aspect: number;
};

type WaveLayer = {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  material: THREE.ShaderMaterial;
  drift: number;
};

const root = document.querySelector<HTMLDivElement>("#app");

if (!root) {
  throw new Error("App root was not found.");
}

root.innerHTML = '<canvas class="scene" aria-label="3D artwork"></canvas>';

const canvas = root.querySelector<HTMLCanvasElement>(".scene");

if (!canvas) {
  throw new Error("Canvas element was not found.");
}

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: true,
  powerPreference: "high-performance"
});
renderer.autoClear = false;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.8));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.setClearColor("#000000", 0);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2("#05070d", 0.022);
const overlayScene = new THREE.Scene();
const overlayCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

const camera = new THREE.PerspectiveCamera(
  34,
  window.innerWidth / window.innerHeight,
  0.1,
  220
);
camera.position.set(0, 0.4, 28);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.enablePan = false;
controls.minDistance = 20;
controls.maxDistance = 36;
controls.minAzimuthAngle = -0.55;
controls.maxAzimuthAngle = 0.55;
controls.minPolarAngle = Math.PI / 2 - 0.35;
controls.maxPolarAngle = Math.PI / 2 + 0.25;
controls.target.set(0, 0, 0);
controls.update();

const pointer = new THREE.Vector2();
window.addEventListener("pointermove", (event) => {
  pointer.x = event.clientX / window.innerWidth - 0.5;
  pointer.y = event.clientY / window.innerHeight - 0.5;
});

const ambientLight = new THREE.AmbientLight("#87d8ff", 0.7);
scene.add(ambientLight);

const keyLight = new THREE.PointLight("#95e4ff", 18, 90, 2);
keyLight.position.set(10, 10, 24);
scene.add(keyLight);

const rimLight = new THREE.PointLight("#ffc06f", 12, 90, 2);
rimLight.position.set(-14, -6, 18);
scene.add(rimLight);

function extractBounds(image: ImageData) {
  const { data, width, height } = image;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] < 16) {
        continue;
      }

      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }

  if (minX > maxX || minY > maxY) {
    throw new Error("Glyph bounds could not be detected.");
  }

  return { minX, minY, maxX, maxY };
}

async function waitForFonts() {
  if ("fonts" in document) {
    await document.fonts.ready;
  }
}

function createGlyphTexture(text: string): GlyphTextureData {
  const sourceCanvas = document.createElement("canvas");
  sourceCanvas.width = 2048;
  sourceCanvas.height = 1200;

  const context = sourceCanvas.getContext("2d");

  if (!context) {
    throw new Error("2D canvas context is not available.");
  }

  context.clearRect(0, 0, sourceCanvas.width, sourceCanvas.height);
  context.fillStyle = "#ffffff";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font =
    '900 760px "Hiragino Sans", "Yu Gothic", "Noto Sans JP", sans-serif';
  context.fillText(text, sourceCanvas.width / 2, sourceCanvas.height / 2 + 44);

  const image = context.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
  const bounds = extractBounds(image);
  const padding = 110;
  const width = bounds.maxX - bounds.minX + padding * 2;
  const height = bounds.maxY - bounds.minY + padding * 2;

  const cropCanvas = document.createElement("canvas");
  cropCanvas.width = width;
  cropCanvas.height = height;

  const cropContext = cropCanvas.getContext("2d");

  if (!cropContext) {
    throw new Error("Cropped 2D canvas context is not available.");
  }

  cropContext.clearRect(0, 0, width, height);
  cropContext.drawImage(
    sourceCanvas,
    bounds.minX - padding,
    bounds.minY - padding,
    width,
    height,
    0,
    0,
    width,
    height
  );

  const texture = new THREE.CanvasTexture(cropCanvas);
  texture.needsUpdate = true;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;

  return {
    texture,
    aspect: cropCanvas.width / cropCanvas.height
  };
}

function createWaveMaterial(
  texture: THREE.CanvasTexture,
  colors: [string, string, string],
  opacity: number,
  layer: number,
  strength: number,
  drift: number,
  blending: THREE.Blending
) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending,
    uniforms: {
      uTexture: { value: texture },
      uTime: { value: 0 },
      uLayer: { value: layer },
      uOpacity: { value: opacity },
      uStrength: { value: strength },
      uDrift: { value: drift },
      uColorA: { value: new THREE.Color(colors[0]) },
      uColorB: { value: new THREE.Color(colors[1]) },
      uColorC: { value: new THREE.Color(colors[2]) }
    },
    vertexShader: `
      varying vec2 vUv;
      varying float vAlpha;
      varying float vWave;

      uniform sampler2D uTexture;
      uniform float uTime;
      uniform float uLayer;
      uniform float uStrength;
      uniform float uDrift;

      void main() {
        vUv = uv;

        float alpha = texture2D(uTexture, uv).a;
        float mask = smoothstep(0.02, 0.18, alpha);
        float waveA = sin(uv.x * 10.0 - uTime * 1.2 + uLayer * 1.4);
        float waveB = sin(uv.y * 7.5 + uTime * 0.92 + uLayer * 2.1);
        float waveC = sin((uv.x + uv.y) * 12.0 - uTime * 0.74 + uLayer * 0.9);
        float ripple = (waveA * 0.55 + waveB * 0.3 + waveC * 0.15) * uStrength;

        vec3 transformed = position;
        transformed.z += ripple * mask;
        transformed.x += sin(uv.y * 8.0 + uTime * 0.85 + uLayer) * uDrift * mask;
        transformed.y += cos(uv.x * 7.0 - uTime * 0.6 + uLayer * 1.5) * uDrift * 0.6 * mask;

        vAlpha = alpha;
        vWave = ripple;

        gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying float vAlpha;
      varying float vWave;

      uniform float uOpacity;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform vec3 uColorC;

      void main() {
        if (vAlpha < 0.02) {
          discard;
        }

        float xMix = smoothstep(0.0, 1.0, vUv.x);
        float yMix = smoothstep(0.0, 1.0, vUv.y);
        float waveMix = clamp(vWave * 0.55 + 0.5, 0.0, 1.0);

        vec3 color = mix(uColorA, uColorB, xMix);
        color = mix(color, uColorC, yMix * 0.35 + waveMix * 0.25);
        color *= 0.82 + waveMix * 0.28;

        gl_FragColor = vec4(color, vAlpha * uOpacity);
      }
    `
  });
}

function createWaveGlyph(textureData: GlyphTextureData) {
  const width = 20;
  const height = width / textureData.aspect;
  const geometry = new THREE.PlaneGeometry(width, height, 280, 180);

  const shadowMaterial = createWaveMaterial(
    textureData.texture,
    ["#0e1a33", "#18325d", "#234877"],
    0.38,
    0.2,
    0.54,
    0.05,
    THREE.NormalBlending
  );
  const shadowMesh = new THREE.Mesh(geometry, shadowMaterial);
  shadowMesh.position.set(0, -0.12, -2.2);
  shadowMesh.scale.setScalar(1.02);
  shadowMesh.renderOrder = 0;

  const bodyMaterial = createWaveMaterial(
    textureData.texture,
    ["#dff5ff", "#89dcff", "#ffd07d"],
    0.98,
    1.0,
    0.78,
    0.09,
    THREE.NormalBlending
  );
  const bodyMesh = new THREE.Mesh(geometry, bodyMaterial);
  bodyMesh.renderOrder = 1;

  const glowMaterial = createWaveMaterial(
    textureData.texture,
    ["#66d8ff", "#9be2ff", "#ffe1a4"],
    0.26,
    2.0,
    1.16,
    0.14,
    THREE.AdditiveBlending
  );
  const glowMesh = new THREE.Mesh(geometry, glowMaterial);
  glowMesh.position.set(0, 0.04, -0.9);
  glowMesh.scale.setScalar(1.015);
  glowMesh.renderOrder = 2;

  const group = new THREE.Group();
  group.add(shadowMesh, bodyMesh, glowMesh);
  group.rotation.x = -0.18;

  const layers: WaveLayer[] = [
    { mesh: shadowMesh, material: shadowMaterial, drift: 0.3 },
    { mesh: bodyMesh, material: bodyMaterial, drift: 0.6 },
    { mesh: glowMesh, material: glowMaterial, drift: 0.9 }
  ];

  const update = (time: number) => {
    layers.forEach((layer, index) => {
      layer.material.uniforms.uTime.value = time + index * 0.28;
      layer.mesh.rotation.z = Math.sin(time * 0.32 + index * 0.7) * 0.01;
      layer.mesh.position.y +=
        (Math.sin(time * 0.54 + index * 0.5) * 0.08 * layer.drift -
          layer.mesh.position.y +
          (index === 0 ? -0.12 : index === 2 ? 0.04 : 0)) *
        0.08;
    });
  };

  return { group, update };
}

function createAura() {
  const geometry = new THREE.CircleGeometry(14, 96);
  const material = new THREE.MeshBasicMaterial({
    color: "#143a6d",
    transparent: true,
    opacity: 0.28
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.z = -5;
  mesh.scale.y = 0.72;
  return mesh;
}

function createNoiseOverlay() {
  const geometry = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uBurst: { value: 0 },
      uResolution: {
        value: new THREE.Vector2(window.innerWidth, window.innerHeight)
      }
    },
    vertexShader: `
      varying vec2 vUv;

      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;

      uniform float uTime;
      uniform float uBurst;
      uniform vec2 uResolution;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(a, b, u.x) +
          (c - a) * u.y * (1.0 - u.x) +
          (d - b) * u.x * u.y;
      }

      void main() {
        vec2 uv = vUv;
        vec2 aspectUv = uv * vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
        float frame = floor(uTime * 28.0);
        float snowFine = hash((uv + uTime * 0.08) * uResolution.xy * 2.2 + frame * 13.7);
        float snowCoarse = hash((floor(uv * uResolution.xy * 0.14) + frame * 0.7) * 2.3);
        float softNoise = noise(aspectUv * 14.0 + vec2(uTime * 0.62, -uTime * 0.45));
        float scan = sin(uv.y * uResolution.y * 0.7 + uTime * 92.0) * 0.5 + 0.5;
        float lineNoise = noise(vec2(uv.y * 58.0 - uTime * 2.5, frame * 0.08));
        float streakMask = smoothstep(0.58, 0.98, lineNoise + uBurst * 0.28);
        float streak = streakMask * (0.4 + 0.6 * hash(vec2(floor(uv.y * 420.0), frame)));
        float bandNoise = noise(vec2(uv.y * 22.0 + uTime * 1.4, floor(uTime * 6.0)));
        float wideBand = smoothstep(0.52, 0.96, bandNoise + uBurst * 0.2);
        float dropoutNoise = noise(vec2(uv.y * 16.0 - uTime * 1.2, floor(uTime * 5.0) + 7.0));
        float dropout = smoothstep(0.72, 0.97, dropoutNoise + uBurst * 0.14);
        float salt = step(0.8 - uBurst * 0.12, snowFine);
        float pepper = step(0.82 - uBurst * 0.1, hash((uv.yx + uTime * 0.05) * uResolution.yx * 1.6 + 91.4));
        float snow = mix(snowFine, 1.0, salt * 0.9);
        snow = mix(snow, 0.0, pepper * 0.8);
        float contrast = clamp(snow * 0.54 + snowCoarse * 0.18 + softNoise * 0.28, 0.0, 1.0);
        float brightness = mix(0.02, 1.0, contrast);
        float intensity = 0.14 + uBurst * 0.34;
        float alpha =
          intensity *
          (0.68 + scan * 0.22 + streak * 0.55 + wideBand * 0.48) *
          (0.9 + snowCoarse * 0.35);
        alpha = min(alpha, 0.72);
        vec3 darkColor = vec3(0.0, 0.0, 0.0);
        vec3 lightColor = vec3(1.0, 1.0, 1.0);
        vec3 bandColor = vec3(1.0, 0.96, 0.88);
        vec3 color = mix(darkColor, lightColor, brightness);
        color = mix(color, bandColor, streak * 0.24 + wideBand * 0.1);
        color = mix(color, darkColor, dropout * 0.45);

        gl_FragColor = vec4(color, alpha);
      }
    `
  });

  const mesh = new THREE.Mesh(geometry, material);
  overlayScene.add(mesh);

  const update = (time: number) => {
    const burstSeed =
      Math.sin(time * 0.92 + 0.4) * 0.46 +
      Math.sin(time * 1.83 + 2.2) * 0.3 +
      Math.sin(time * 3.76 + 1.1) * 0.2 +
      Math.sin(time * 7.1 + 0.7) * 0.08;
    const baseBurst = THREE.MathUtils.smoothstep(burstSeed, 0.18, 0.76);
    const spike = Math.pow(
      Math.max(0, Math.sin(time * 13.5 + 0.8) * 0.5 + 0.5),
      18
    );
    const burst = THREE.MathUtils.clamp(baseBurst + spike * 0.7, 0, 1);

    material.uniforms.uTime.value = time;
    material.uniforms.uBurst.value = burst;
  };

  const resize = () => {
    material.uniforms.uResolution.value.set(
      window.innerWidth,
      window.innerHeight
    );
  };

  return { update, resize };
}

let noiseOverlayRef: ReturnType<typeof createNoiseOverlay> | null = null;

async function init() {
  await waitForFonts();

  const stage = new THREE.Group();
  scene.add(stage);

  const aura = createAura();
  stage.add(aura);

  const glyphTexture = createGlyphTexture("ぎる");
  const waveGlyph = createWaveGlyph(glyphTexture);
  stage.add(waveGlyph.group);
  const noiseOverlay = createNoiseOverlay();

  const clock = new THREE.Clock();

  function render() {
    const time = clock.getElapsedTime();

    waveGlyph.update(time);
    noiseOverlay.update(time);

    stage.rotation.y +=
      (pointer.x * 0.12 + Math.sin(time * 0.2) * 0.04 - stage.rotation.y) *
      0.04;
    stage.rotation.x +=
      (-pointer.y * 0.08 + Math.cos(time * 0.22) * 0.015 - stage.rotation.x) *
      0.04;
    stage.position.y = Math.sin(time * 0.46) * 0.18;
    aura.rotation.z = time * 0.06;

    controls.update();
    renderer.clear();
    renderer.render(scene, camera);
    renderer.render(overlayScene, overlayCamera);
    requestAnimationFrame(render);
  }

  render();

  return noiseOverlay;
}

function handleResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.8));
  renderer.setSize(window.innerWidth, window.innerHeight);
  noiseOverlayRef?.resize();
}

window.addEventListener("resize", handleResize);

void init().then((noiseOverlay) => {
  noiseOverlayRef = noiseOverlay;
  noiseOverlay.resize();
  handleResize();
});
