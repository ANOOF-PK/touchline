// All textures are painted here with plain Canvas 2D, from our own shapes and token art.
export const WIDTH = 1000;
export const HEIGHT = 600;
export const FIELD = { x: 45, y: 35, w: 910, h: 530 };

type Ctx = CanvasRenderingContext2D;
const make = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
};
const linear = (g: Ctx, x0: number, y0: number, x1: number, y1: number, stops: string[]) => {
  const f = g.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((s, i) => f.addColorStop(i / (stops.length - 1), s));
  return f;
};
const radial = (g: Ctx, x: number, y: number, r0: number, r1: number, stops: string[], x1 = x, y1 = y) => {
  const f = g.createRadialGradient(x, y, r0, x1, y1, r1);
  stops.forEach((s, i) => f.addColorStop(i / (stops.length - 1), s));
  return f;
};
const disc = (g: Ctx, x: number, y: number, r: number, fill: string | CanvasGradient) => {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
};
const box = (g: Ctx, x: number, y: number, w: number, h: number, r: number) => {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
};

export function paintPitch(): HTMLCanvasElement {
  const [c, g] = make(WIDTH, HEIGHT);
  const right = FIELD.x + FIELD.w, bottom = FIELD.y + FIELD.h, midY = HEIGHT / 2;

  // Lacquered frame.
  g.fillStyle = linear(g, 0, 0, 0, HEIGHT, ['#4a5a78', '#1b2338', '#0d1222', '#2a3552']);
  g.fillRect(0, 0, WIDTH, HEIGHT);
  box(g, 5, 5, WIDTH - 10, HEIGHT - 10, 22);
  g.strokeStyle = linear(g, 0, 0, WIDTH, HEIGHT, ['#fff3b0', '#c98a1c', '#ffe27a', '#8a5a0c']);
  g.lineWidth = 6;
  g.stroke();

  // Grass with mowing stripes.
  const inner = { x: 14, y: 14, w: WIDTH - 28, h: HEIGHT - 28 };
  g.save();
  box(g, inner.x, inner.y, inner.w, inner.h, 14);
  g.clip();
  g.fillStyle = '#1f8f2e';
  g.fillRect(0, 0, WIDTH, HEIGHT);
  for (let i = 0; i < 10; i += 2) {
    g.fillStyle = '#2fae3b';
    g.fillRect(FIELD.x + (i * FIELD.w) / 10, 0, FIELD.w / 10, HEIGHT);
  }
  // Blades: a fixed pseudo-random speckle so the turf is the same every time.
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = rand() > 0.5 ? 'rgba(190,255,120,.13)' : 'rgba(0,50,10,.16)';
    g.fillRect(rand() * WIDTH, rand() * HEIGHT, 1.5, 3 + rand() * 3);
  }
  // Floodlights, then a darker edge.
  for (const x of [250, 750]) {
    g.fillStyle = radial(g, x, 190, 0, 340, ['rgba(255,255,210,.22)', 'rgba(255,255,210,0)']);
    g.fillRect(0, 0, WIDTH, HEIGHT);
  }
  g.fillStyle = radial(g, WIDTH / 2, midY, 220, 620, ['rgba(0,20,10,0)', 'rgba(0,20,10,.55)']);
  g.fillRect(0, 0, WIDTH, HEIGHT);
  g.shadowColor = 'rgba(0,0,0,.6)';
  g.shadowBlur = 24;
  box(g, inner.x - 12, inner.y - 12, inner.w + 24, inner.h + 24, 20);
  g.lineWidth = 22;
  g.strokeStyle = '#0d1222';
  g.stroke();
  g.restore();

  // Chalk lines.
  g.strokeStyle = 'rgba(255,255,255,.92)';
  g.lineWidth = 3.5;
  g.shadowColor = 'rgba(220,255,220,.7)';
  g.shadowBlur = 6;
  g.strokeRect(FIELD.x, FIELD.y, FIELD.w, FIELD.h);
  g.beginPath();
  g.moveTo(WIDTH / 2, FIELD.y);
  g.lineTo(WIDTH / 2, bottom);
  g.stroke();
  g.beginPath();
  g.arc(WIDTH / 2, midY, 84, 0, Math.PI * 2);
  g.stroke();
  for (const [x, dir] of [[FIELD.x, 1], [right, -1]]) {
    g.strokeRect(dir > 0 ? x : x - 150, midY - 145, 150, 290);
    g.strokeRect(dir > 0 ? x : x - 62, midY - 88, 62, 176);
  }
  disc(g, WIDTH / 2, midY, 6, '#fff');
  g.shadowBlur = 0;

  return c;
}
