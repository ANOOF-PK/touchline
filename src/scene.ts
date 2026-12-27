// The 3D table. It only draws what the rules decided; it never changes game state.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { FIELD, HEIGHT, WIDTH, paintPitch } from './art';
import { COLS, ROWS } from './rules';
import type { Side, Square, State } from './rules';

const DIE = 1.05;
const TOKEN_R = 0.4;
const TOKEN_H = 0.2;
const BALL_R = 0.17;
const world = (q: Square, y = 0) => new THREE.Vector3(q.x - (COLS - 1) / 2, y, q.y - (ROWS - 1) / 2);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

// Repaints the jersey and backdrop of a token portrait in the chosen colour, leaving skin, hair and trim.
function recolour(canvas: HTMLCanvasElement, image: HTMLImageElement, side: Side, hex: string) {
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  if (hex === (side === 'blue' ? '#1673f0' : '#e2242f')) return;
  const target = { h: 0, s: 0, l: 0 };
  new THREE.Color(hex).getHSL(target, THREE.SRGBColorSpace);
  const data = g.getImageData(0, 0, canvas.width, canvas.height);
  const d = data.data, c = new THREE.Color(), hsl = { h: 0, s: 0, l: 0 };
  for (let i = 0; i < d.length; i += 4) {
    c.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace).getHSL(hsl, THREE.SRGBColorSpace);
    const hue = hsl.h * 360;
    const team = side === 'blue' ? hue > 195 && hue < 250 && hsl.s > 0.2 : (hue < 13 || hue > 340) && hsl.s > 0.45;
    if (!team || hsl.l < 0.12) continue;
    c.setHSL(target.h, hsl.s * Math.min(1, target.s / 0.75), hsl.l * Math.min(1.1, target.l / 0.5), THREE.SRGBColorSpace);
    c.convertLinearToSRGB();
    d[i] = c.r * 255; d[i + 1] = c.g * 255; d[i + 2] = c.b * 255;
  }
  g.putImageData(data, 0, 0);
}

type Tween = { start: number; ms: number; step: (t: number) => void; done: () => void };
export type Marks = { selected?: Square; moves?: Square[]; targets?: Square[]; line?: [Square, Square] };

export class Table {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  private tokens: THREE.Group[] = [];
  private faces: THREE.Mesh[] = [];
  private ball: THREE.Mesh;
  private ring: THREE.Mesh;
  private marks = new THREE.Group();
  private teamRings: THREE.Mesh[] = [];
  private flip = 0;
  private turningTo = 0;
  private latest?: State;
  private tall = false;
  private dice: THREE.Mesh[] = [];
  private diceMaterials: THREE.Material[];
  private paint: ((hex: string) => void)[] = [];
  paused = false;
  private dropping = false;
  private confetti: { mesh: THREE.Mesh; v: THREE.Vector3 }[] = [];
  private tweens: Tween[] = [];
  private eye = new THREE.Vector3();
  private shake = 0;
  private last = 0;

  constructor(private host: HTMLElement, state: State, base: string, onTap: (q: Square) => void) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.82;
    host.append(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    const sun = new THREE.DirectionalLight(0xfff4dc, 1.9);
    sun.position.set(-4, 9, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = sun.shadow.camera.bottom = -8;
    sun.shadow.camera.right = sun.shadow.camera.top = 8;
    sun.shadow.radius = 4;
    this.scene.add(sun, new THREE.HemisphereLight(0xcfe4ff, 0x234018, 0.5), this.marks);

    this.buildBoard();
    this.buildGoals();
    this.diceMaterials = [2, 5, 1, 6, 3, 4].map(v => this.pips(v));
    for (const p of state.players) {
      const art = document.createElement('canvas');
      art.width = art.height = 128;
      const image = new Image();
      const map = new THREE.CanvasTexture(art);
      map.colorSpace = THREE.SRGBColorSpace;
      const colour = p.side === 'blue' ? 0x1673f0 : 0xe2242f;
      const lacquer = new THREE.MeshPhysicalMaterial({ color: colour, roughness: 0.25, metalness: 0.3, clearcoat: 1 });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(TOKEN_R, TOKEN_R * 1.04, TOKEN_H, 48), lacquer);
      body.position.y = TOKEN_H / 2;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(TOKEN_R - 0.035, 0.038, 16, 64), lacquer);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = TOKEN_H;
      const face = new THREE.Mesh(
        new THREE.CircleGeometry(TOKEN_R - 0.05, 48),
        new THREE.MeshPhysicalMaterial({ map, transparent: true, roughness: 0.35, clearcoat: 0.6, envMapIntensity: 0.5 }));
      face.rotation.x = -Math.PI / 2;
      face.position.y = TOKEN_H + 0.004;
      body.castShadow = rim.castShadow = true;
      body.userData.id = rim.userData.id = face.userData.id = p.id;
      const token = new THREE.Group();
      token.add(body, rim, face);
      let chosen = p.side === 'blue' ? '#1673f0' : '#e2242f';
      const paint = () => {
        if (!image.complete || !image.naturalWidth) return;
        recolour(art, image, p.side, chosen);
        map.needsUpdate = true;
      };
      image.onload = paint;
      image.src = `${base}assets/${p.side}-${p.number}.png`;
      this.paint.push(hex => { chosen = hex; lacquer.color.set(hex); paint(); });
      this.scene.add(token);
      this.tokens.push(token);
      this.faces.push(face);
    }

    this.ball = this.buildBall();
    this.ring = new THREE.Mesh(
      new THREE.TorusGeometry(TOKEN_R + 0.09, 0.035, 12, 64),
      new THREE.MeshBasicMaterial({ color: 0xffdd33 }));
    this.ring.rotation.x = Math.PI / 2;
    this.ring.visible = false;
    this.scene.add(this.ball, this.ring);
    // A soft ring under every token of the side whose turn it is.
    for (const p of state.players) {
      const halo = new THREE.Mesh(
        new THREE.RingGeometry(TOKEN_R + 0.03, TOKEN_R + 0.2, 48),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }));
      halo.rotation.x = -Math.PI / 2;
      this.scene.add(halo);
      this.teamRings.push(halo);
    }

    const ray = new THREE.Raycaster();
    const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.renderer.domElement.addEventListener('pointerup', e => {
      const r = this.renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
      const hit = ray.intersectObjects(this.tokens, true)[0];
      const point = hit ? hit.object.parent!.position : ray.ray.intersectPlane(ground, new THREE.Vector3());
      if (point) onTap({ x: Math.round(point.x + (COLS - 1) / 2), y: Math.round(point.z + (ROWS - 1) / 2) });
    });

    new ResizeObserver(() => this.fit()).observe(host);
    this.fit();
    this.snap(state);
    this.renderer.setAnimationLoop(t => this.frame(t));
  }

  // Where a square appears on the page, in CSS pixels.
  screenPoint(q: Square) {
    const v = world(q, TOKEN_H).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  private buildBoard() {
    const map = new THREE.CanvasTexture(paintPitch());
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const w = (WIDTH / FIELD.w) * COLS, d = (HEIGHT / FIELD.h) * ROWS;
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map, roughness: 0.9, envMapIntensity: 0.25 }));
    grass.rotation.x = -Math.PI / 2;
    grass.receiveShadow = true;
    const slab = new THREE.Mesh(
      new RoundedBoxGeometry(w + 0.35, 0.5, d + 0.35, 4, 0.18),
      new THREE.MeshPhysicalMaterial({ color: 0x141c33, roughness: 0.3, metalness: 0.4, clearcoat: 1 }));
    slab.position.y = -0.27;
    this.scene.add(slab, grass);
  }

  private buildGoals() {
    const chrome = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.15, metalness: 0.85 });
    const half = 1, height = 0.7, depth = 0.4;
    for (const dir of [-1, 1]) {
      const x = (dir * COLS) / 2;
      const bar = (length: number, position: THREE.Vector3, rotate?: 'x') => {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, length, 16), chrome);
        m.position.copy(position);
        if (rotate) m.rotation.x = Math.PI / 2;
        m.castShadow = true;
        this.scene.add(m);
      };
      bar(height, new THREE.Vector3(x, height / 2, -half));
      bar(height, new THREE.Vector3(x, height / 2, half));
      bar(half * 2, new THREE.Vector3(x, height, 0), 'x');
      const points: number[] = [];
      const back = x + dir * depth;
      for (let z = -half; z <= half + 0.001; z += 0.2) points.push(x, height, z, back, 0, z);
      for (let k = 0; k <= 1.001; k += 0.25) {
        points.push(x + dir * depth * k, height * (1 - k), -half, x + dir * depth * k, height * (1 - k), half);
      }
      for (const z of [-half, half]) points.push(x, 0, z, back, 0, z);
      const net = new THREE.BufferGeometry();
      net.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      this.scene.add(new THREE.LineSegments(net, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 })));
    }
  }

  // White sphere with a dark patch around each of the twelve icosahedron corners.
  private buildBall() {
    const geometry = new THREE.IcosahedronGeometry(BALL_R, 12);
    const at = geometry.getAttribute('position');
    const t = (1 + Math.sqrt(5)) / 2;
    const corners = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
      .map(([x, y, z]) => new THREE.Vector3(x, y, z).normalize());
    const colours: number[] = [];
    const mid = new THREE.Vector3(), v = new THREE.Vector3();
    for (let i = 0; i < at.count; i += 3) {
      mid.set(0, 0, 0);
      for (let k = 0; k < 3; k++) mid.add(v.fromBufferAttribute(at, i + k));
      mid.normalize();
      const dark = corners.some(c => c.angleTo(mid) < 0.34);
      for (let k = 0; k < 3; k++) colours.push(...(dark ? [0.03, 0.03, 0.05] : [0.92, 0.92, 0.9]));
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
    const ball = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, clearcoat: 1 }));
    ball.castShadow = true;
    return ball;
  }

  // Team colours for tokens and the rings under them.
  setColours(state: State, colours: Record<Side, string>) {
    state.players.forEach((p, i) => {
      this.paint[i](colours[p.side]);
      (this.teamRings[i].material as THREE.MeshBasicMaterial).color.set(colours[p.side]).lerp(new THREE.Color(0xffffff), 0.55);
    });
  }

  private pips(value: number) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#f7f5ee';
    g.fillRect(0, 0, 128, 128);
    const spots: Record<number, number[]> = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
    g.fillStyle = value === 1 ? '#c81e2b' : '#141828';
    for (const s of spots[value]) {
      g.beginPath();
      g.arc(32 + (s % 3) * 32, 32 + Math.floor(s / 3) * 32, value === 1 ? 17 : 12, 0, Math.PI * 2);
      g.fill();
    }
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshPhysicalMaterial({ map, roughness: 0.2, clearcoat: 1, envMapIntensity: 0.7 });
  }

  // Dice fly in from their owner's side of the screen and stop with the rolled values up.
  async throwDice(throws: { value: number; side: Side }[]) {
    this.hideDice();
    const up = new THREE.Vector3(0, 1, 0);
    const normals: Record<number, THREE.Vector3> = {
      1: new THREE.Vector3(0, 1, 0), 6: new THREE.Vector3(0, -1, 0), 2: new THREE.Vector3(1, 0, 0),
      5: new THREE.Vector3(-1, 0, 0), 3: new THREE.Vector3(0, 0, 1), 4: new THREE.Vector3(0, 0, -1)
    };
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0).setY(0).normalize();
    const near = new THREE.Vector3().copy(this.eye).setY(0).normalize();
    await Promise.all(throws.map(({ value, side }, i) => {
      const die = new THREE.Mesh(new RoundedBoxGeometry(DIE, DIE, DIE, 4, 0.13), this.diceMaterials);
      die.castShadow = true;
      this.scene.add(die);
      this.dice.push(die);
      const end = right.clone().multiplyScalar((i - (throws.length - 1) / 2) * 1.5).addScaledVector(near, 0.3 + THREE.MathUtils.randFloatSpread(0.5));
      end.y = DIE / 2;
      const start = end.clone().addScaledVector(right, side === 'blue' ? -3.6 : 3.6).addScaledVector(near, 2.4);
      start.y = 2.6;
      const final = new THREE.Quaternion().setFromAxisAngle(up, THREE.MathUtils.randFloatSpread(0.6))
        .multiply(new THREE.Quaternion().setFromUnitVectors(normals[value], up));
      const axis = new THREE.Vector3().randomDirection();
      const spin = new THREE.Quaternion();
      return this.tween(1050 + i * 130, t => {
        const e = easeOut(t);
        die.position.lerpVectors(start, end, e);
        die.position.y = DIE / 2 + Math.abs(Math.cos(t * Math.PI * 2.5)) * Math.pow(1 - t, 2) * 2.1;
        die.quaternion.copy(spin.setFromAxisAngle(axis, (1 - e) * Math.PI * 7)).multiply(final);
      });
    }));
    await this.wait(400);
  }

  hideDice() {
    this.dice.forEach(d => this.scene.remove(d));
    this.dice = [];
  }

  // Players drop onto the table one after another at the start of a match.
  intro(state: State) {
    this.snap(state);
    this.dropping = true;
    state.players.forEach((p, i) => {
      const token = this.tokens[i];
      const home = world(p);
      token.position.copy(home).setY(6);
      void this.tween(650 + i * 70, t => {
        if (!this.dropping) return;
        const k = Math.max(0, (t * (650 + i * 70) - i * 70) / 650);
        const fall = k < 0.7 ? 1 - Math.pow(k / 0.7, 2) : Math.sin(((k - 0.7) / 0.3) * Math.PI) * 0.06;
        token.position.copy(home).setY(fall * 6 > 0 ? (k < 0.7 ? fall * 6 : fall * 3) : 0);
      });
    });
  }

  // Tilted broadcast view. Tall screens look from behind a goal so the pitch stays large.
  private fit() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    const tall = this.tall = w < h * 1.05;
    const tilt = THREE.MathUtils.degToRad(tall ? 64 : 60);
    // Only tall screens turn the table; a wide view stays put.
    const angle = tall ? -Math.PI / 2 + this.flip : 0;
    const from = new THREE.Vector3(Math.sin(angle) * Math.cos(tilt), Math.sin(tilt), Math.cos(angle) * Math.cos(tilt));
    this.faces.forEach(f => { f.rotation.z = angle; });
    const corners = [-1, 1].flatMap(x => [-1, 1].flatMap(z => [new THREE.Vector3(x * 5.55, 0, z * (ROWS / 2 + 0.45)), new THREE.Vector3(x * 5.55, 0.7, z * (ROWS / 2 + 0.45))]));
    let near = 5, far = 120;
    for (let i = 0; i < 30; i++) {
      const mid = (near + far) / 2;
      this.camera.position.copy(from).multiplyScalar(mid);
      this.camera.lookAt(0, 0, 0);
      this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld();
      const inside = corners.every(c => { const p = c.clone().project(this.camera); return Math.abs(p.x) < 0.995 && Math.abs(p.y) < 0.995; });
      if (inside) far = mid; else near = mid;
    }
    this.camera.position.copy(from).multiplyScalar(far);
    this.camera.lookAt(0, 0, 0);
    this.eye.copy(this.camera.position);
    // Resizing empties the canvas; draw now so there is no blank frame.
    this.renderer.render(this.scene, this.camera);
  }

  private frame(now: number) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    for (const tw of [...this.tweens]) {
      if (tw.start < 0) tw.start = now;
      if (this.paused) { tw.start += dt * 1000; continue; }
      const t = Math.min(1, (now - tw.start) / tw.ms);
      tw.step(t);
      if (t === 1) {
        this.tweens.splice(this.tweens.indexOf(tw), 1);
        tw.done();
      }
    }
    this.ring.scale.setScalar(1 + Math.sin(now / 180) * 0.06);
    this.teamRings.forEach((halo, i) => {
      halo.position.set(this.tokens[i].position.x, 0.015, this.tokens[i].position.z);
      (halo.material as THREE.MeshBasicMaterial).opacity = 0.6 + Math.sin(now / 260) * 0.3;
    });
    for (const c of [...this.confetti]) {
      c.v.y -= 6 * dt;
      c.mesh.position.addScaledVector(c.v, dt);
      c.mesh.rotation.x += 7 * dt;
      c.mesh.rotation.y += 5 * dt;
      if (c.mesh.position.y < 0) {
        this.scene.remove(c.mesh);
        this.confetti.splice(this.confetti.indexOf(c), 1);
      }
    }
    this.shake = Math.max(0, this.shake - dt);
    this.camera.position.copy(this.eye);
    if (this.shake) this.camera.position.x += Math.sin(now / 22) * this.shake * 0.25;
    this.renderer.render(this.scene, this.camera);
  }

  private tween(ms: number, step: (t: number) => void) {
    return new Promise<void>(done => this.tweens.push({ start: -1, ms, step, done }));
  }
  wait(ms: number) { return this.tween(ms, () => {}); }

  // Stops all motion. Promises from stopped animations never resolve.
  clear() {
    this.tweens = [];
    this.shake = 0;
    this.turningTo = this.flip = 0;
    this.fit();
    this.confetti.forEach(c => this.scene.remove(c.mesh));
    this.confetti = [];
    this.hideDice();
    this.tokens.forEach(t => t.rotation.set(0, 0, 0));
  }

  private ballSpot(state: State) {
    if (state.atKickoff) return new THREE.Vector3(0, BALL_R, 0);
    const p = world(state.ball, BALL_R);
    // A held ball sits just outside its token.
    if (state.ball.carrier !== null) p.add(new THREE.Vector3(0.36, 0, 0.3).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.tall ? this.flip : 0));
    return p;
  }

  // Highlight the side to play and, if asked, turn the table so they see it from their end.
  face(state: State, autoFlip: boolean) {
    this.latest = state;
    this.teamRings.forEach((halo, i) => { halo.visible = !state.winner && state.players[i].side === state.active; });
    const goal = autoFlip && state.active === 'red' ? Math.PI : 0;
    if (goal === this.turningTo) return;
    this.turningTo = goal;
    const from = this.flip;
    void this.tween(750, t => {
      if (goal !== this.turningTo) return;
      this.flip = from + (goal - from) * easeInOut(t);
      this.fit();
      if (t === 1) void this.settle(this.latest!);
    });
  }

  snap(state: State) {
    state.players.forEach((p, i) => this.tokens[i].position.copy(world(p)));
    this.ball.position.copy(this.ballSpot(state));
  }

  private rollBallTo(to: THREE.Vector3, ms: number, lift: number) {
    const from = this.ball.position.clone();
    const way = to.clone().sub(from).setY(0);
    const distance = way.length();
    if (distance < 0.01 && !lift) return Promise.resolve();
    const axis = new THREE.Vector3(0, 1, 0).cross(way).normalize();
    let turned = 0;
    return this.tween(ms, t => {
      const e = easeOut(t);
      this.ball.position.lerpVectors(from, to, e);
      this.ball.position.y += Math.sin(Math.PI * e) * lift;
      this.ball.rotateOnWorldAxis(axis, (e * distance - turned) / BALL_R);
      turned = e * distance;
    });
  }

  async pass(to: Square) {
    const end = world(to, BALL_R);
    const d = end.distanceTo(this.ball.position);
    await this.rollBallTo(end, 380 + d * 90, d > 2.5 ? d * 0.22 : 0);
  }

  async shoot(dir: number, goal: boolean, keeper: Square) {
    const end = goal
      ? new THREE.Vector3((dir * COLS) / 2 + dir * 0.25, BALL_R, THREE.MathUtils.randFloatSpread(1.2))
      : world(keeper, BALL_R + 0.25).add(new THREE.Vector3(-dir * 0.35, 0, 0));
    await this.rollBallTo(end, 420, goal ? 0.5 : 0.35);
    if (!goal) return;
    this.shake = 0.6;
    const colours = [0xffd23d, 0xffffff, 0x2b9dff, 0xff4b3a];
    for (let i = 0; i < 110; i++) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.16), new THREE.MeshBasicMaterial({ color: colours[i % 4], side: THREE.DoubleSide }));
      mesh.position.set(end.x - dir, 0.3, end.z);
      this.confetti.push({ mesh, v: new THREE.Vector3(THREE.MathUtils.randFloatSpread(4) - dir, 2 + Math.random() * 4, THREE.MathUtils.randFloatSpread(4)) });
      this.scene.add(mesh);
    }
    await this.wait(1100);
  }

  // The tackler slides in and springs back.
  async lunge(id: number, at: Square) {
    const token = this.tokens[id];
    const home = token.position.clone();
    const reach = world(at).sub(home).multiplyScalar(0.55);
    await this.tween(420, t => token.position.copy(home).addScaledVector(reach, Math.sin(Math.PI * easeInOut(t))));
  }

  // Bring everything to where the state says it is.
  async settle(state: State) {
    this.dropping = false;
    const moves = state.players.map((p, i) => {
      const token = this.tokens[i];
      const from = token.position.clone(), to = world(p);
      const d = from.distanceTo(to);
      if (d < 0.01) return Promise.resolve();
      const lean = new THREE.Vector3(0, 1, 0).cross(to.clone().sub(from)).normalize();
      return this.tween(300 + d * 110, t => {
        const e = easeInOut(t);
        token.position.lerpVectors(from, to, e);
        token.position.y = Math.sin(Math.PI * e) * Math.min(0.5, 0.15 + d * 0.06);
        token.quaternion.setFromAxisAngle(lean, Math.sin(Math.PI * 2 * e) * 0.16);
      });
    });
    const spot = this.ballSpot(state);
    await Promise.all([...moves, this.rollBallTo(spot, 300 + spot.distanceTo(this.ball.position) * 90, 0)]);
  }

  mark(marks: Marks) {
    this.marks.clear();
    const tile = (q: Square, colour: number, opacity: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.copy(world(q, 0.012));
      this.marks.add(m);
    };
    marks.moves?.forEach(q => tile(q, 0xffffff, 0.38));
    marks.targets?.forEach(q => tile(q, 0x46c8ff, 0.6));
    this.ring.visible = !!marks.selected;
    if (marks.selected) this.ring.position.copy(world(marks.selected, 0.05));
    if (marks.line) {
      const [a, b] = marks.line.map(q => world(q, 0.45));
      const count = Math.ceil(a.distanceTo(b) / 0.28);
      for (let i = 1; i < count; i++) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffe14a }));
        dot.position.lerpVectors(a, b, i / count);
        this.marks.add(dot);
      }
    }
  }
}
