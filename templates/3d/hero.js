// The live 3D in the home banner: a location-aware AI agent hovering over a
// holographic city map, with location pins, AR arrows walking to one of them and a
// little globe in its hand. Source for templates/scene.bundle.js (npm run build:3d).
// templates/reveal.js loads it after the page has finished, and only when the
// visitor has not asked for less motion or less data. Until then, and without it,
// the banner shows its photograph, so nothing depends on this file.
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, Points, Color, Vector3, MathUtils,
  SphereGeometry, CapsuleGeometry, CylinderGeometry, ConeGeometry, TorusGeometry, RingGeometry,
  CircleGeometry, IcosahedronGeometry, LatheGeometry, ShapeGeometry, Shape, BufferGeometry,
  Float32BufferAttribute, Vector2, MeshPhysicalMaterial, MeshBasicMaterial, PointsMaterial,
  CanvasTexture, TextureLoader, PlaneGeometry, AdditiveBlending, DoubleSide, DirectionalLight, HemisphereLight, PointLight,
  PMREMGenerator, SRGBColorSpace, ACESFilmicToneMapping
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const host = document.querySelector('[data-model="hero"]');
const hero = host && host.closest('.hero');
if (host && hero) start();

function start() {
  const rad = MathUtils.degToRad;
  const style = getComputedStyle(document.documentElement);
  /** Colours come from templates/tokens.css, never from here (R12). */
  const tint = (name) => new Color(style.getPropertyValue(`--c-${name}`).trim() || 'white');
  const NAVY = tint('navy');
  const BLUE = tint('blue');
  const SKY = tint('sky');
  const ORANGE = tint('orange');
  const WHITE = new Color('white');
  const INK = new Color('black').lerp(NAVY, 0.35);

  /* ---------- Renderer, scene, light ---------- */
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0, 0);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.3;
  const canvas = renderer.domElement;
  canvas.className = 'model-live';
  canvas.setAttribute('aria-hidden', 'true');
  host.append(canvas);

  const scene = new Scene();
  scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.85;
  scene.add(new HemisphereLight(SKY, NAVY, 1.1));
  const key = new DirectionalLight(WHITE, 2.2);
  key.position.set(-4, 6, 7);
  scene.add(key);
  const rim = new DirectionalLight(SKY, 3.2);
  rim.position.set(5, 3, -6);
  scene.add(rim);
  const warm = new DirectionalLight(ORANGE, 0.9);
  warm.position.set(6, -1, 4);
  scene.add(warm);

  /* ---------- Materials ---------- */
  const shell = new MeshPhysicalMaterial({ color: WHITE, roughness: 0.28, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.12 });
  const trim = new MeshPhysicalMaterial({ color: NAVY, roughness: 0.35, metalness: 0.4, clearcoat: 0.6 });
  const joint = new MeshPhysicalMaterial({ color: INK, roughness: 0.45, metalness: 0.7 });
  const glass = new MeshPhysicalMaterial({ color: INK, roughness: 0.05, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.02 });
  const glow = (color, opacity = 1) => new MeshBasicMaterial({ color, transparent: opacity < 1, opacity, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
  const eyeGlow = glow(SKY);
  // A smile under the eyes: a short arc of light on the visor.
  const smileShape = new TorusGeometry(0.12, 0.014, 8, 32, Math.PI * 0.7);
  const coreGlow = glow(ORANGE);

  const mesh = (geometry, material, x = 0, y = 0, z = 0) => {
    const m = new Mesh(geometry, material);
    m.position.set(x, y, z);
    return m;
  };

  /* ---------- The agent ---------- */
  const agent = new Group();
  agent.scale.setScalar(1.15);
  scene.add(agent);

  // Torso: a turned profile, broad at the shoulders, narrow at the waist.
  const torsoProfile = [[0, -0.95], [0.32, -0.95], [0.42, -0.7], [0.5, -0.3], [0.62, 0.15], [0.68, 0.45], [0.6, 0.62], [0.3, 0.72], [0, 0.72]]
    .map(([x, y]) => new Vector2(x, y));
  const torso = mesh(new LatheGeometry(torsoProfile, 48), shell, 0, 0, 0);
  torso.scale.set(1, 1, 0.72);
  agent.add(torso);
  // The chest panel: dark glass set into the shell, the orange core in its middle.
  const chest = mesh(new SphereGeometry(0.5, 48, 32), glass, 0, 0.22, 0.3);
  chest.scale.set(0.82, 0.5, 0.5);
  agent.add(chest);
  for (const side of [-1, 1]) {
    const stripe = mesh(new CapsuleGeometry(0.025, 0.26, 6, 12), glow(SKY, 0.85), side * 0.27, 0.22, 0.52);
    stripe.rotation.z = Math.PI / 2 + side * 0.25;
    agent.add(stripe);
  }
  const core = mesh(new SphereGeometry(0.1, 24, 16), coreGlow, 0, 0.22, 0.55);
  agent.add(core);
  const coreRing = mesh(new TorusGeometry(0.15, 0.018, 12, 48), glow(ORANGE, 0.7), 0, 0.22, 0.55);
  agent.add(coreRing);
  const coreLight = new PointLight(ORANGE, 2.5, 2.2, 2);
  coreLight.position.set(0, 0.2, 0.7);
  agent.add(coreLight);
  agent.add(mesh(new TorusGeometry(0.4, 0.035, 12, 48), trim, 0, -0.55, 0).rotateX(Math.PI / 2));

  // The XR Masters mark on its belly, from the same file the site's header uses.
  const mark = new TextureLoader().load('/brand/xr-masters-mark.webp');
  mark.colorSpace = SRGBColorSpace;
  mark.anisotropy = 8;
  // Unlit, so the brand colours stay the brand colours under the scene's lights.
  const badge = mesh(new PlaneGeometry(0.48, 0.47), new MeshBasicMaterial({
    map: mark, transparent: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2
  }), 0, -0.29, 0.372);
  badge.rotation.x = 0.19; // leans with the shell, which widens towards the shoulders
  agent.add(badge);

  // Hover thruster instead of legs: it floats above the map.
  const thruster = mesh(new ConeGeometry(0.3, 0.45, 40, 1, true), joint, 0, -1.15, 0);
  thruster.rotation.x = Math.PI;
  agent.add(thruster);
  const flame = mesh(new ConeGeometry(0.22, 0.7, 32, 1, true), glow(SKY, 0.35), 0, -1.65, 0);
  flame.rotation.x = Math.PI;
  agent.add(flame);

  // Neck and head; the head follows the pointer.
  agent.add(mesh(new CylinderGeometry(0.12, 0.15, 0.25, 24), joint, 0, 0.82, 0));
  const head = new Group();
  head.position.set(0, 1.25, 0);
  agent.add(head);
  const skull = mesh(new SphereGeometry(0.46, 48, 32), shell);
  skull.scale.set(1, 1.08, 1);
  head.add(skull);
  const visor = mesh(new SphereGeometry(0.47, 48, 32, Math.PI * 0.14, Math.PI * 0.72, Math.PI * 0.3, Math.PI * 0.36), glass);
  visor.scale.set(1.02, 1.08, 1.04);
  head.add(visor);
  for (const side of [-1, 1]) {
    const eye = mesh(new CapsuleGeometry(0.035, 0.09, 6, 16), eyeGlow, side * 0.15, 0.04, 0.46);
    eye.rotation.z = Math.PI / 2;
    head.add(eye);
    const ear = mesh(new CylinderGeometry(0.13, 0.13, 0.08, 32), trim, side * 0.46, 0, 0);
    ear.rotation.z = Math.PI / 2;
    head.add(ear);
    const earGlow = mesh(new TorusGeometry(0.09, 0.015, 8, 32), glow(SKY, 0.9), side * 0.505, 0, 0);
    earGlow.rotation.y = Math.PI / 2;
    head.add(earGlow);
  }
  const smile = mesh(smileShape, eyeGlow, 0, -0.08, 0.455);
  smile.rotation.z = Math.PI + Math.PI * 0.15;
  head.add(smile);
  const antenna = mesh(new CylinderGeometry(0.012, 0.012, 0.28, 8), joint, 0, 0.6, 0);
  head.add(antenna);
  const beacon = mesh(new SphereGeometry(0.05, 16, 12), glow(ORANGE, 0.9), 0, 0.76, 0);
  head.add(beacon);

  // Arms: shoulder, upper arm, elbow, forearm, hand. One rests, one holds the globe.
  function arm(side) {
    const shoulder = new Group();
    shoulder.position.set(side * 0.78, 0.48, 0);
    agent.add(shoulder);
    shoulder.add(mesh(new SphereGeometry(0.2, 32, 24), trim));
    const upper = mesh(new CapsuleGeometry(0.12, 0.42, 8, 24), shell, 0, -0.36, 0);
    shoulder.add(upper);
    const elbow = new Group();
    elbow.position.set(0, -0.68, 0);
    shoulder.add(elbow);
    elbow.add(mesh(new SphereGeometry(0.11, 24, 16), joint));
    elbow.add(mesh(new CapsuleGeometry(0.1, 0.38, 8, 24), shell, 0, -0.3, 0));
    const hand = mesh(new SphereGeometry(0.12, 24, 16), trim, 0, -0.6, 0);
    hand.scale.set(1, 0.8, 1.15);
    elbow.add(hand);
    return { shoulder, elbow, hand };
  }
  const left = arm(-1);
  const right = arm(1);
  // The right arm is raised, forearm forward, palm up: presenting.
  right.shoulder.rotation.set(rad(-25), 0, rad(18));
  right.elbow.rotation.set(rad(-95), 0, 0);
  left.shoulder.rotation.set(rad(10), 0, rad(-14));
  left.elbow.rotation.set(rad(-28), 0, rad(6));

  // The globe it holds: a wireframe world with a pin going round it.
  const globe = new Group();
  scene.add(globe);
  const world = mesh(new IcosahedronGeometry(0.28, 2), new MeshBasicMaterial({ color: SKY, wireframe: true, transparent: true, opacity: 0.75, blending: AdditiveBlending, depthWrite: false }));
  globe.add(world);
  globe.add(mesh(new SphereGeometry(0.24, 32, 24), glow(BLUE, 0.35)));
  const orbit = new Group();
  globe.add(orbit);
  const tinyPin = pin(ORANGE, 0.32);
  tinyPin.position.set(0.34, 0, 0);
  orbit.add(tinyPin);

  /* ---------- The map underneath ---------- */
  const map = new Group();
  map.position.y = -2.15;
  scene.add(map);

  // A city drawn once into a texture: blocks, streets, a few highlighted routes.
  const paper = document.createElement('canvas');
  paper.width = paper.height = 1024;
  const g = paper.getContext('2d');
  const sky = `#${SKY.getHexString()}`;
  const fade = g.createRadialGradient(512, 512, 60, 512, 512, 512);
  fade.addColorStop(0, 'rgba(255,255,255,0.9)');
  fade.addColorStop(0.75, 'rgba(255,255,255,0.35)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.strokeStyle = sky;
  g.fillStyle = sky;
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let x = 40; x < 1000; x += 64) {
    for (let y = 40; y < 1000; y += 64) {
      if (random() < 0.18) continue;
      g.globalAlpha = 0.08 + random() * 0.2;
      const w = 34 + random() * 18;
      const h = 34 + random() * 18;
      g.fillRect(x + (52 - w) / 2, y + (52 - h) / 2, w, h);
    }
  }
  g.globalAlpha = 0.5;
  g.lineWidth = 2;
  for (let i = 8; i < 1024; i += 64) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 1024); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(1024, i); g.stroke();
  }
  g.globalAlpha = 1;
  g.lineWidth = 6;
  g.beginPath(); g.moveTo(8, 520); g.lineTo(1016, 520); g.moveTo(520, 8); g.lineTo(520, 1016); g.stroke();
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = fade;
  g.fillRect(0, 0, 1024, 1024);
  const city = new CanvasTexture(paper);
  city.colorSpace = SRGBColorSpace;
  const ground = mesh(new CircleGeometry(4.2, 96), new MeshBasicMaterial({ map: city, transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false, toneMapped: false }));
  ground.rotation.x = -Math.PI / 2;
  map.add(ground);
  const edge = mesh(new RingGeometry(4.15, 4.22, 128), glow(SKY, 0.6));
  edge.rotation.x = -Math.PI / 2;
  map.add(edge);
  const pad = mesh(new RingGeometry(0.55, 0.62, 64), glow(SKY, 0.9));
  pad.rotation.x = -Math.PI / 2;
  pad.position.y = 0.01;
  map.add(pad);

  // Rings that run out from under the agent: it is scanning where it is.
  const pulses = [0, 1, 2].map((i) => {
    const ring = mesh(new RingGeometry(0.96, 1, 96), glow(SKY, 0.5));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    ring.userData.phase = i / 3;
    map.add(ring);
    return ring;
  });

  // Location pins with a beam of light under each.
  function pin(color, size = 1) {
    const p = new Group();
    const material = new MeshPhysicalMaterial({ color, roughness: 0.25, clearcoat: 1, emissive: color, emissiveIntensity: 0.35 });
    p.add(mesh(new SphereGeometry(0.16 * size, 32, 24), material, 0, 0.36 * size, 0));
    const point = mesh(new ConeGeometry(0.13 * size, 0.34 * size, 32), material, 0, 0.17 * size, 0);
    point.rotation.x = Math.PI;
    p.add(point);
    p.add(mesh(new SphereGeometry(0.065 * size, 16, 12), new MeshBasicMaterial({ color: WHITE }), 0, 0.37 * size, 0.1 * size));
    return p;
  }
  const spots = [[-2.6, 0.9, ORANGE], [2.4, -0.6, SKY], [1.3, 2.4, ORANGE], [-1.5, -2.3, SKY], [3.1, 1.9, SKY]];
  const pins = spots.map(([x, z, color], i) => {
    const p = pin(color);
    p.position.set(x, 0.25, z);
    p.userData.phase = i * 1.3;
    map.add(p);
    const beam = mesh(new CylinderGeometry(0.02, 0.09, 1, 16, 1, true), glow(color, 0.4), x, 0.5, z);
    map.add(beam);
    const dot = mesh(new RingGeometry(0.12, 0.2, 32), glow(color, 0.8), x, 0.02, z);
    dot.rotation.x = -Math.PI / 2;
    map.add(dot);
    return p;
  });

  // AR arrows walking from under the agent to the first pin: the route it suggests.
  const chevron = new Shape();
  chevron.moveTo(-0.16, -0.1); chevron.lineTo(0, 0.08); chevron.lineTo(0.16, -0.1);
  chevron.lineTo(0.16, 0.02); chevron.lineTo(0, 0.2); chevron.lineTo(-0.16, 0.02); chevron.closePath();
  const chevronShape = new ShapeGeometry(chevron);
  const route = [new Vector3(0.4, 0.04, 0.5), new Vector3(-0.8, 0.04, 1.4), new Vector3(-2.0, 0.04, 1.3), new Vector3(-2.6, 0.04, 0.9)];
  const along = (t) => {
    const n = route.length - 1;
    const i = Math.min(n - 1, Math.floor(t * n));
    return route[i].clone().lerp(route[i + 1], t * n - i);
  };
  const arrows = Array.from({ length: 9 }, (_, i) => {
    const a = mesh(chevronShape, new MeshBasicMaterial({ color: SKY, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false }));
    a.rotation.x = -Math.PI / 2;
    a.userData.phase = i / 9;
    map.add(a);
    return a;
  });

  // Dust in the light.
  const dustCount = 160;
  const dust = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    const r = 1.2 + random() * 3.4;
    const t = random() * Math.PI * 2;
    dust.set([Math.cos(t) * r, random() * 4.5, Math.sin(t) * r], i * 3);
  }
  const motes = new BufferGeometry();
  motes.setAttribute('position', new Float32BufferAttribute(dust, 3));
  const sparkle = new Points(motes, new PointsMaterial({ color: SKY, size: 0.035, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false }));
  sparkle.position.y = -2.15;
  scene.add(sparkle);

  /* ---------- Camera: the agent sits beside the headline, never under it ---------- */
  const camera = new PerspectiveCamera(30, 1, 0.1, 100);
  let width = 0;
  let height = 0;
  let density = Math.min(window.devicePixelRatio || 1, 1.75);
  const aim = new Vector3(0, -0.35, 0);
  function fit() {
    width = host.clientWidth;
    height = host.clientHeight;
    if (!width || !height) return;
    renderer.setPixelRatio(density);
    renderer.setSize(width, height, false);
    const aspect = width / height;
    camera.aspect = aspect;
    // Wide: beside the headline. Narrow (the same 899 px as site.css): above it, in
    // the room the banner keeps free at its top.
    const narrow = matchMedia('(max-width: 899px)').matches;
    const room = narrow ? parseFloat(getComputedStyle(hero).paddingTop) / height : 1;
    const fill = narrow ? room * 1.05 : 0.95;
    const across = narrow ? 0.5 : 0.71;
    const down = narrow ? room * 0.56 : 0.5;
    const distance = 6.6 / fill / (2 * Math.tan(rad(camera.fov / 2)));
    camera.position.set(0, 1.4, distance);
    camera.lookAt(aim);
    camera.setViewOffset(width, height, (0.5 - across) * width, (0.5 - down) * height, width, height);
    camera.updateProjectionMatrix();
  }

  /* ---------- Motion ---------- */
  const pointer = { x: 0, y: 0 };
  addEventListener('pointermove', (e) => {
    pointer.x = e.clientX / innerWidth * 2 - 1;
    pointer.y = e.clientY / innerHeight * 2 - 1;
  }, { passive: true });
  const look = { x: 0, y: 0 };
  const turn = { y: 0, v: 0, drag: false };
  let last = null;
  hero.addEventListener('pointerdown', (e) => {
    if (e.button || e.target.closest('a, button, h1, p')) return;
    last = e.clientX;
    turn.drag = true;
    hero.classList.add('is-dragging');
  });
  addEventListener('pointermove', (e) => {
    if (last === null) return;
    turn.v = (e.clientX - last) * 0.006;
    turn.y += turn.v;
    last = e.clientX;
  }, { passive: true });
  const drop = () => { last = null; turn.drag = false; hero.classList.remove('is-dragging'); };
  addEventListener('pointerup', drop);
  addEventListener('pointercancel', drop);
  hero.classList.add('is-draggable');

  const palm = new Vector3();
  let born = 0;
  let before = 0;
  let slow = 0;
  let frames = 0;
  let visible = true;
  let live = false;

  function frame(now) {
    if (!visible || document.hidden) { running = false; return; }
    requestAnimationFrame(frame);
    const dt = Math.min(0.08, (now - (before || now)) / 1000);
    // A machine that cannot keep up gets fewer pixels first, then the photograph back.
    if (before && ++frames > 30) slow = slow * 0.95 + (now - before) * 0.05;
    before = now;
    if (frames > 120 && slow > 45) {
      if (density > 1) { density = 1; fit(); frames = 0; slow = 0; } else { stop(); return; }
    }
    if (!born) born = now;
    const t = (now - born) / 1000;
    const rise = Math.min(1, t / 1.4);
    const ease = rise * rise * (3 - 2 * rise);

    // Floating, breathing, looking.
    agent.position.y = Math.sin(t * 1.3) * 0.08 + (1 - ease) * -0.6;
    agent.rotation.y = Math.sin(t * 0.35) * 0.12;
    look.x += (pointer.x * 0.5 - look.x) * (1 - Math.pow(0.02, dt));
    look.y += (pointer.y * 0.3 - look.y) * (1 - Math.pow(0.02, dt));
    head.rotation.set(look.y * 0.6, look.x * 0.8 - agent.rotation.y, Math.sin(t * 0.9) * 0.03);
    right.elbow.rotation.z = Math.sin(t * 1.1) * 0.05;
    left.shoulder.rotation.x = rad(6) + Math.sin(t * 0.9 + 1) * 0.04;
    const pulse = 0.75 + Math.sin(t * 3) * 0.25;
    coreLight.intensity = 2 * pulse;
    core.scale.setScalar(0.9 + pulse * 0.15);
    coreRing.rotation.z = t * 1.5;
    beacon.material.opacity = pulse;
    flame.scale.set(1, 0.85 + Math.sin(t * 14) * 0.08 + Math.sin(t * 23) * 0.05, 1);

    // The globe sits just above the raised palm.
    agent.updateMatrixWorld();
    right.hand.getWorldPosition(palm);
    globe.position.set(palm.x, palm.y + 0.42 + Math.sin(t * 2) * 0.03, palm.z);
    world.rotation.y = t * 0.6;
    orbit.rotation.set(0.4, t * 1.6, 0);
    globe.scale.setScalar(ease);

    // The map turns slowly; pins bob; rings and arrows run.
    if (!turn.drag) {
      turn.y += turn.v;
      turn.v *= Math.pow(0.08, dt);
    }
    map.rotation.y = t * 0.04 + turn.y;
    sparkle.rotation.y = map.rotation.y * 0.6;
    for (const p of pins) {
      p.position.y = 0.25 + Math.sin(t * 1.6 + p.userData.phase) * 0.08;
      p.rotation.y = t * 0.8 + p.userData.phase;
      p.scale.setScalar(ease);
    }
    for (const ring of pulses) {
      const k = (t * 0.35 + ring.userData.phase) % 1;
      ring.scale.setScalar(0.6 + k * 3.4);
      ring.material.opacity = (1 - k) * 0.5 * ease;
    }
    for (const a of arrows) {
      const k = (t * 0.18 + a.userData.phase) % 1;
      const here = along(k);
      const ahead = along(Math.min(1, k + 0.02));
      a.position.copy(here);
      a.rotation.z = Math.atan2(-(ahead.x - here.x), -(ahead.z - here.z)) + Math.PI;
      a.material.opacity = Math.sin(k * Math.PI) * 0.95 * ease;
    }
    const positions = motes.attributes.position;
    for (let i = 0; i < dustCount; i++) {
      let y = positions.getY(i) + dt * 0.12;
      if (y > 4.5) y = 0;
      positions.setY(i, y);
    }
    positions.needsUpdate = true;

    // Scrolling away tips the scene back a little.
    const box = hero.getBoundingClientRect();
    const scroll = MathUtils.clamp(-box.top / Math.max(1, box.height), 0, 1);
    scene.rotation.x = scroll * 0.25;

    renderer.render(scene, camera);
    if (!live) { live = true; hero.classList.add('is-live'); }
  }

  let running = false;
  function go() {
    if (running || !visible || document.hidden) return;
    running = true;
    before = 0;
    requestAnimationFrame(frame);
  }
  function stop() {
    visible = false;
    hero.classList.remove('is-live', 'is-draggable');
    hero.classList.add('no-scene');
    canvas.remove();
    watcher.disconnect();
    sizes.disconnect();
    renderer.dispose();
  }
  const watcher = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; go(); });
  watcher.observe(host);
  const sizes = new ResizeObserver(fit);
  sizes.observe(host);
  document.addEventListener('visibilitychange', go);
  canvas.addEventListener('webglcontextlost', stop);
  fit();
  // The graphics card prepares its programs beside the page instead of holding it up.
  renderer.compileAsync(scene, camera).catch(() => {}).then(go);
}
