import Phaser from 'phaser';
import './style.css';
type Side = 'blue' | 'red';
type Player = {
  body: Phaser.GameObjects.Image;
  side: Side;
  vx: number;
  vy: number;
  number: number;
  keeper: boolean;
  shadow: Phaser.GameObjects.Arc;
};
const WIDTH = 1000;
const HEIGHT = 600;
const STOP_SPEED = 30;
const MAX_STEP = 1 / 240;
const BALL_BOUNCE = 0.6;
const MAX_BALL_SPEED = 900;
const FIELD = { x: 35, y: 35, w: 930, h: 530 };
const FORMATION = [
  [120, 300], [260, 180], [260, 420],
  [410, 180], [410, 420], [455, 300]
] as const;
let pitch: PitchScene;
class PitchScene extends Phaser.Scene {
  players: Player[] = [];
  ball!: Phaser.GameObjects.Image;
  selectRing!: Phaser.GameObjects.Arc;
  ballShadow!: Phaser.GameObjects.Arc;
  aimLine!: Phaser.GameObjects.Graphics;
  ballVx = 0;
  ballVy = 0;
  active: Side = 'blue';
  scores = { blue: 0, red: 0 };
  selected: Player | null = null;
  dragging = false;
  dragStart = { x: 0, y: 0 };
  toastTimer = 0;
  matchOver = false;
  moving = false;
  constructor() { super('pitch'); }
  preload() {
    this.load.setPath(`${import.meta.env.BASE_URL}assets/`);
    for (const side of ['blue', 'red']) {
      for (let n = 1; n <= FORMATION.length; n++) this.load.image(`${side}-${n}`, `${side}-${n}.png`);
    }
    this.load.image('ball', 'ball.png');
  }
  create() {
    pitch = this;
    this.drawField();
    this.aimLine = this.add.graphics().setDepth(10);
    this.ballShadow = this.add.circle(WIDTH / 2 + 2, HEIGHT / 2 + 3, 8, 0x07110d, 0.35).setDepth(5);
    this.ball = this.add.image(WIDTH / 2, HEIGHT / 2, 'ball').setDisplaySize(17, 17).setDepth(6);
    this.selectRing = this.add.circle(0, 0, 23).setStrokeStyle(4, 0xffc627).setDepth(3).setVisible(false);
    this.createTeams();
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.pointerDown(p));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => this.pointerMove(p));
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => this.pointerUp(p));
    this.input.on('pointerupoutside', (p: Phaser.Input.Pointer) => this.pointerUp(p));
    this.refreshUI();
  }
  drawField() {
    const g = this.add.graphics();
    const right = FIELD.x + FIELD.w, bottom = FIELD.y + FIELD.h, midY = HEIGHT / 2;
    // Cork board edge around the grass.
    g.fillStyle(0xa8844f, 1).fillRect(0, 0, WIDTH, HEIGHT);
    g.fillStyle(0x3f6a22, 1).fillRect(10, 10, WIDTH - 20, HEIGHT - 20);
    for (let i = 0; i < 10; i += 2) {
      g.fillStyle(0x527e2b, 1).fillRect(FIELD.x + i * FIELD.w / 10, 10, FIELD.w / 10, HEIGHT - 20);
    }
    g.fillStyle(0x1f2a18, 0.55);
    g.fillRect(FIELD.x - 22, midY - 65, 22, 130);
    g.fillRect(right, midY - 65, 22, 130);
    g.lineStyle(1, 0xf1ead2, 0.35);
    for (let y = midY - 65; y <= midY + 65; y += 13) {
      g.lineBetween(FIELD.x - 22, y, FIELD.x, y);
      g.lineBetween(right, y, right + 22, y);
    }
    g.lineStyle(3, 0xf1ead2, 0.95);
    g.strokeRect(FIELD.x, FIELD.y, FIELD.w, FIELD.h);
    g.lineBetween(WIDTH / 2, FIELD.y, WIDTH / 2, bottom);
    g.strokeCircle(WIDTH / 2, midY, 82);
    g.strokeRect(FIELD.x, midY - 145, 150, 290);
    g.strokeRect(right - 150, midY - 145, 150, 290);
    g.strokeRect(FIELD.x, midY - 75, 62, 150);
    g.strokeRect(right - 62, midY - 75, 62, 150);
    // Penalty arcs: the part of each spot's circle that lies outside the box.
    const arc = Math.acos(40 / 82);
    g.beginPath(); g.arc(FIELD.x + 110, midY, 82, -arc, arc); g.strokePath();
    g.beginPath(); g.arc(right - 110, midY, 82, Math.PI - arc, Math.PI + arc); g.strokePath();
    g.fillStyle(0xf1ead2, 1);
    for (const x of [FIELD.x + 110, WIDTH / 2, right - 110]) g.fillCircle(x, midY, 4);
    const corner = (x: number, y: number, from: number) => {
      g.beginPath(); g.arc(x, y, 20, from, from + Math.PI / 2); g.strokePath();
    };
    corner(FIELD.x, FIELD.y, 0);
    corner(right, FIELD.y, Math.PI / 2);
    corner(right, bottom, Math.PI);
    corner(FIELD.x, bottom, Math.PI * 1.5);
  }
  createTeams() {
    FORMATION.forEach(([x, y], i) => this.addPlayer('blue', x, y, i + 1, i === 0));
    FORMATION.forEach(([x, y], i) => this.addPlayer('red', WIDTH - x, y, i + 1, i === 0));
  }
  addPlayer(side: Side, x: number, y: number, number: number, keeper: boolean) {
    const shadow = this.add.circle(x + 3, y + 5, 20, 0x07110d, 0.35).setDepth(2);
    const body = this.add.image(x, y, `${side}-${number}`).setDisplaySize(41, 41).setDepth(4);
    this.players.push({ body, side, vx: 0, vy: 0, number, keeper, shadow });
  }
  pointerDown(pointer: Phaser.Input.Pointer) {
    if (this.matchOver || this.dragging || this.moving) return;
    const point = this.pointerToWorld(pointer);
    // At least a 22px touch radius on screen, however small the pitch is drawn.
    const reach = Math.max(25, 22 * this.scale.displayScale.x);
    const distanceTo = (p: Player) =>
      Phaser.Math.Distance.Between(point.x, point.y, p.body.x, p.body.y);
    const player = this.players
      .filter(p => p.side === this.active && distanceTo(p) < reach)
      .sort((a, b) => distanceTo(a) - distanceTo(b))[0];
    if (!player) return;
    this.selected = player;
    this.dragging = true;
    this.dragStart = { x: point.x, y: point.y };
    this.drawAim(point.x, point.y);
    this.refreshUI();
  }
  pointerMove(pointer: Phaser.Input.Pointer) {
    if (!this.dragging || !this.selected) return;
    const point = this.pointerToWorld(pointer);
    this.drawAim(point.x, point.y);
    const distance = Phaser.Math.Distance.Between(
      this.dragStart.x, this.dragStart.y, point.x, point.y
    );
    this.setPower(Math.min(100, Math.round(distance / 1.45)));
  }
  pointerUp(pointer: Phaser.Input.Pointer) {
    if (!this.dragging || !this.selected) return;
    const point = this.pointerToWorld(pointer);
    const dx = this.dragStart.x - point.x;
    const dy = this.dragStart.y - point.y;
    const length = Math.hypot(dx, dy);
    // A gesture the browser cancels (system swipe, incoming call) is not a flick.
    if (length > 8 && !pointer.wasCanceled) {
      const speed = Math.min(650, length * 3.25);
      this.selected.vx = (dx / length) * speed;
      this.selected.vy = (dy / length) * speed;
      this.moving = true;
      this.finishTurn();
    }
    this.dragging = false;
    this.selected = null;
    this.aimLine.clear();
    this.setPower(0);
    this.refreshUI();
  }
  drawAim(x: number, y: number) {
    if (!this.selected) return;
    this.aimLine.clear();
    this.aimLine.lineStyle(3, 0xf1d7a5, 0.9);
    this.aimLine.lineBetween(this.selected.body.x, this.selected.body.y, x, y);
    this.aimLine.fillStyle(0xf1d7a5, 0.9).fillCircle(x, y, 5);
    // Dots on the far side of the token show which way it will travel.
    const dx = this.selected.body.x - x, dy = this.selected.body.y - y;
    const length = Math.hypot(dx, dy);
    if (length <= 8) return;
    const reach = Math.min(length, 200);
    this.aimLine.fillStyle(0xffffff, 0.85);
    for (let d = 32; d <= reach + 24; d += 16) {
      this.aimLine.fillCircle(this.selected.body.x + (dx / length) * d, this.selected.body.y + (dy / length) * d, 3);
    }
  }
  finishTurn() {
    this.active = this.active === 'blue' ? 'red' : 'blue';
    this.refreshUI();
  }
  update(_time: number, deltaMs: number) {
    const frame = Math.min(deltaMs / 1000, 0.04);
    const steps = Math.ceil(frame / MAX_STEP);
    for (let i = 0; i < steps; i++) this.step(frame / steps);
    this.ballShadow.setPosition(this.ball.x + 2, this.ball.y + 3);
    for (const player of this.players) {
      player.shadow.setPosition(player.body.x + 3, player.body.y + 5);
    }
    this.selectRing.setVisible(this.selected !== null);
    if (this.selected) this.selectRing.setPosition(this.selected.body.x, this.selected.body.y);
    this.updateMoving();
  }
  step(dt: number) {
    for (const player of this.players) {
      player.body.x += player.vx * dt;
      player.body.y += player.vy * dt;
      player.vx *= Math.pow(0.16, dt);
      player.vy *= Math.pow(0.16, dt);
      this.keepInField(player.body, 18);
    }
    this.resolvePlayerCollisions();
    this.ball.x += this.ballVx * dt;
    this.ball.y += this.ballVy * dt;
    this.ballVx *= Math.pow(0.11, dt);
    this.ballVy *= Math.pow(0.11, dt);
    this.resolveBallContacts();
    this.checkBall();
  }
  updateMoving() {
    const playerMoving = this.players.some(p => Math.hypot(p.vx, p.vy) > STOP_SPEED);
    const moving = playerMoving || Math.hypot(this.ballVx, this.ballVy) > STOP_SPEED;
    if (!moving) {
      for (const player of this.players) { player.vx = 0; player.vy = 0; }
      this.ballVx = 0;
      this.ballVy = 0;
    }
    if (moving !== this.moving) {
      this.moving = moving;
      this.refreshUI();
    }
  }
  resolvePlayerCollisions() {
    for (let i = 0; i < this.players.length; i++) {
      for (let j = i + 1; j < this.players.length; j++) {
        const a = this.players[i], b = this.players[j];
        const dx = b.body.x - a.body.x, dy = b.body.y - a.body.y;
        const distance = Math.hypot(dx, dy) || 1;
        if (distance < 36) {
          const push = (36 - distance) * 0.5;
          a.body.x -= (dx / distance) * push;
          a.body.y -= (dy / distance) * push;
          b.body.x += (dx / distance) * push;
          b.body.y += (dy / distance) * push;
        }
      }
    }
  }
  resolveBallContacts() {
    for (const player of this.players) {
      const dx = this.ball.x - player.body.x;
      const dy = this.ball.y - player.body.y;
      const distance = Math.hypot(dx, dy) || 1;
      if (distance >= 25) continue;
      const nx = dx / distance, ny = dy / distance;
      this.ball.x = player.body.x + nx * 25;
      this.ball.y = player.body.y + ny * 25;
      // Speed of the ball towards the token along the contact normal.
      const closing = (this.ballVx - player.vx) * nx + (this.ballVy - player.vy) * ny;
      if (closing < 0) {
        this.ballVx -= (1 + BALL_BOUNCE) * closing * nx;
        this.ballVy -= (1 + BALL_BOUNCE) * closing * ny;
      }
    }
    const speed = Math.hypot(this.ballVx, this.ballVy);
    if (speed > MAX_BALL_SPEED) {
      this.ballVx *= MAX_BALL_SPEED / speed;
      this.ballVy *= MAX_BALL_SPEED / speed;
    }
  }
  keepInField(object: Phaser.GameObjects.Image, radius: number) {
    object.x = Phaser.Math.Clamp(object.x, FIELD.x + radius, FIELD.x + FIELD.w - radius);
    object.y = Phaser.Math.Clamp(object.y, FIELD.y + radius, FIELD.y + FIELD.h - radius);
  }
  checkBall() {
    const inGoalMouth = this.ball.y > HEIGHT / 2 - 64 && this.ball.y < HEIGHT / 2 + 64;
    if (this.ball.x < FIELD.x - 5 && inGoalMouth) { this.score('red'); return; }
    if (this.ball.x > FIELD.x + FIELD.w + 5 && inGoalMouth) { this.score('blue'); return; }
    if (!inGoalMouth && (this.ball.x < FIELD.x + 5 || this.ball.x > FIELD.x + FIELD.w - 5)) {
      this.ballVx *= -0.7;
      this.ball.x = Phaser.Math.Clamp(this.ball.x, FIELD.x + 5, FIELD.x + FIELD.w - 5);
    }
    if (this.ball.y < FIELD.y + 5 || this.ball.y > FIELD.y + FIELD.h - 5) {
      this.ballVy *= -0.7;
      this.ball.y = Phaser.Math.Clamp(this.ball.y, FIELD.y + 5, FIELD.y + FIELD.h - 5);
    }
  }
  score(side: Side) {
    if (this.matchOver) return;
    this.scores[side]++;
    this.showToast(`${side === 'blue' ? 'NORTH' : 'SOUTH'} SCORES!`);
    this.ball.setPosition(WIDTH / 2, HEIGHT / 2);
    this.ballVx = 0;
    this.ballVy = 0;
    this.resetFormation();
    this.active = side === 'blue' ? 'red' : 'blue';
    if (this.scores[side] >= 3) {
      this.matchOver = true;
      this.showToast(`${side === 'blue' ? 'NORTH' : 'SOUTH'} WINS THE MATCH`);
    }
    this.refreshUI();
  }
  resetFormation() {
    this.players.forEach((player, index) => {
        const [x, y] = FORMATION[index % 6];
        player.body.setPosition(index < 6 ? x : WIDTH - x, y);
        player.vx = 0;
        player.vy = 0;
      });
  }
  pointerToWorld(pointer: Phaser.Input.Pointer) {
    const camera = this.cameras.main;
    return camera.getWorldPoint(pointer.x, pointer.y);
  }
  setPower(value: number) {
    const fill = document.getElementById('power-fill');
    if (fill) fill.style.width = `${value}%`;
  }
  refreshUI() {
    const blue = document.getElementById('score-blue');
    const red = document.getElementById('score-red');
    const turn = document.getElementById('turn-label');
    const instruction = document.getElementById('instruction');
    const period = document.getElementById('period');
    if (blue) blue.textContent = String(this.scores.blue);
    if (red) red.textContent = String(this.scores.red);
    if (turn) {
      turn.textContent = this.active === 'blue' ? 'NORTH' : 'SOUTH';
      turn.style.color = this.active === 'blue' ? '#8fb6d1' : '#d98b7d';
    }
    if (instruction) {
      instruction.textContent = this.matchOver
      ? 'Match complete. Restart to play again.'
      : this.moving
      ? 'Wait for play to stop.'
      : `${this.active === 'blue' ? 'Blue' : 'Red'} team: choose a player, pull back and release.`;
    }
    if (period) period.textContent = this.matchOver ? 'FULL TIME' : 'IN PLAY';
    const pass = document.getElementById('pass') as HTMLButtonElement | null;
    const shoot = document.getElementById('shoot') as HTMLButtonElement | null;
    if (pass) pass.disabled = true;
    if (shoot) shoot.disabled = true;
  }
  showToast(message: string) {
    const element = document.getElementById('toast');
    if (!element) return;
    element.textContent = message;
    element.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => element.classList.remove('show'), 1600);
  }
  restart() {
    this.scores = { blue: 0, red: 0 };
    this.active = 'blue';
    this.matchOver = false;
    this.moving = false;
    this.ball.setPosition(WIDTH / 2, HEIGHT / 2);
    this.ballVx = 0;
    this.ballVy = 0;
    this.resetFormation();
    this.aimLine.clear();
    this.dragging = false;
    this.selected = null;
    this.setPower(0);
    this.refreshUI();
    this.showToast('NEW MATCH · NORTH KICKS OFF');
  }
}
const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#28533d',
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: WIDTH,
      height: HEIGHT
    },
    scene: [PitchScene],
    render: { antialias: true, roundPixels: false }
  });
document.getElementById('restart')?.addEventListener('click', () => pitch?.restart());
document.getElementById('pass')?.addEventListener('click', () => pitch?.showToast('Passing is planned for Phase 2.'));
document.getElementById('shoot')?.addEventListener('click', () => pitch?.showToast('Dice shooting is planned for Phase 2.'));
new ResizeObserver(() => {
  if (game.isBooted) { game.scale.getParentBounds(); game.scale.refresh(); }
}).observe(document.getElementById('game')!);
