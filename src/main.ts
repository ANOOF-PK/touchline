import Phaser from 'phaser';
import './style.css';
import { FIELD, HEIGHT, WIDTH, paintBall, paintPitch, paintShadow, paintToken } from './art';
import {
  COLS, ROWS, STATS, carrier, endTurn, kickoff, move, moveTargets, other, playerName, preview, resolve, rollDie, sideName, targets
} from './rules';
import type { Action, Player, Result, Square, State } from './rules';

// KICKOFF is instant; RESOLVE and END_TURN happen when the result is dismissed.
type Phase = 'SELECT_PLAYER' | 'CHOOSE_ACTION' | 'CHOOSE_TARGET' | 'PREVIEW' | 'ROLLING' | 'RESULT' | 'RESOLVE' | 'FULL_TIME';
type Token = { body: Phaser.GameObjects.Image; shadow: Phaser.GameObjects.Image };

const CELL = { w: FIELD.w / COLS, h: FIELD.h / ROWS };
const centre = (q: Square) => ({ x: FIELD.x + (q.x + 0.5) * CELL.w, y: FIELD.y + (q.y + 0.5) * CELL.h });
const el = (id: string) => document.getElementById(id)!;
const button = (id: string) => el(id) as HTMLButtonElement;
// A die face: nine cells, pips chosen by CSS from data-v.
const die = (value: number, cls = '') => {
  const d = document.createElement('span');
  d.className = `die ${cls}`;
  d.dataset.v = String(value);
  d.setAttribute('aria-label', `Die showing ${value}`);
  for (let i = 0; i < 9; i++) d.append(document.createElement('i'));
  return d;
};

let pitch: PitchScene | undefined;

class PitchScene extends Phaser.Scene {
  state: State = kickoff('blue');
  phase: Phase = 'SELECT_PLAYER';
  selected: number | null = null;
  action: 'move' | Action | null = null;
  target: number | null = null;
  result: Result | null = null;
  tokens: Token[] = [];
  marks!: Phaser.GameObjects.Graphics;
  ball!: Phaser.GameObjects.Image;
  ballShadow!: Phaser.GameObjects.Image;
  ring!: Phaser.GameObjects.Arc;
  // Ground position of the ball; the sprite is drawn above it when it is in the air.
  spot = { x: 0, y: 0 };
  timer = 0;

  constructor() { super('pitch'); }
  preload() {
    this.load.setPath(`${import.meta.env.BASE_URL}assets/`);
    for (const side of ['blue', 'red']) {
      for (let n = 1; n <= 6; n++) this.load.image(`${side}-${n}`, `${side}-${n}.png`);
    }
    this.load.image('ball', 'ball.png');
  }
  create() {
    pitch = this;
    const source = (key: string) => this.textures.get(key).getSourceImage() as HTMLImageElement;
    this.textures.addCanvas('pitch-art', paintPitch());
    this.textures.addCanvas('shade', paintShadow());
    this.textures.addCanvas('ball-art', paintBall(source('ball')));
    for (const p of this.state.players) {
      this.textures.addCanvas(`token-${p.side}-${p.number}`, paintToken(source(`${p.side}-${p.number}`), p.side));
    }
    this.add.image(WIDTH / 2, HEIGHT / 2, 'pitch-art').setDepth(0);
    this.marks = this.add.graphics().setDepth(1);
    this.tokens = this.state.players.map(p => ({
      shadow: this.add.image(0, 0, 'shade').setDisplaySize(96, 70).setDepth(2),
      body: this.add.image(0, 0, `token-${p.side}-${p.number}`).setDisplaySize(86, 86).setDepth(4)
    }));
    this.ballShadow = this.add.image(0, 0, 'shade').setDisplaySize(42, 28).setDepth(5);
    this.ball = this.add.image(0, 0, 'ball-art').setDisplaySize(36, 36).setDepth(6);
    this.ring = this.add.circle(0, 0, 46).setStrokeStyle(5, 0xffe14a).setDepth(3).setVisible(false);
    this.tweens.add({ targets: this.ring, alpha: 0.35, duration: 520, yoyo: true, repeat: -1 });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (p.wasCanceled) return;
      const w = this.cameras.main.getWorldPoint(p.x, p.y);
      this.tap({ x: Math.floor((w.x - FIELD.x) / CELL.w), y: Math.floor((w.y - FIELD.y) / CELL.h) });
    });
    this.place(false);
    this.refresh();
  }

  player(id: number | null) { return this.state.players.find(p => p.id === id); }

  tap(q: Square) {
    if (!['SELECT_PLAYER', 'CHOOSE_ACTION', 'CHOOSE_TARGET'].includes(this.phase)) return;
    const hit = this.state.players.find(p => p.x === q.x && p.y === q.y);
    const actor = this.player(this.selected);
    if (this.phase === 'CHOOSE_TARGET' && actor) {
      if (this.action === 'move') {
        if (moveTargets(this.state, actor).some(s => s.x === q.x && s.y === q.y)) {
          this.state = move(this.state, actor.id, q);
          this.phase = 'CHOOSE_ACTION';
          this.action = null;
          this.place(true);
          this.refresh();
          return;
        }
      } else if (hit && targets(this.state, actor, this.action as Action).some(t => t.id === hit.id)) {
        this.target = hit.id;
        this.phase = 'PREVIEW';
        this.refresh();
        return;
      }
    }
    if (hit && hit.side === this.state.active) {
      this.selected = hit.id;
      this.action = null;
      this.phase = 'CHOOSE_ACTION';
      this.refresh();
    }
  }

  choose(action: 'move' | Action) {
    const actor = this.player(this.selected);
    if (!actor || (this.phase !== 'CHOOSE_ACTION' && this.phase !== 'CHOOSE_TARGET')) return;
    this.action = action;
    if (action === 'move' || action === 'pass') this.phase = 'CHOOSE_TARGET';
    else {
      this.target = targets(this.state, actor, action)[0].id;
      this.phase = 'PREVIEW';
    }
    this.refresh();
  }

  cancel() {
    if (this.phase !== 'CHOOSE_TARGET' && this.phase !== 'PREVIEW') return;
    this.phase = 'CHOOSE_ACTION';
    this.action = null;
    this.refresh();
  }

  roll() {
    if (this.phase !== 'PREVIEW') return;
    // The dice are thrown once, here. Everything after this only shows the result.
    this.result = resolve(this.state, this.selected!, this.action as Action, this.target!, rollDie);
    this.phase = 'ROLLING';
    this.refresh();
    let ticks = 0;
    this.timer = window.setInterval(() => {
      if (++ticks < 10) {
        document.querySelectorAll<HTMLElement>('.die').forEach(d => { d.dataset.v = String(rollDie()); });
        return;
      }
      window.clearInterval(this.timer);
      this.phase = 'RESULT';
      this.refresh();
    }, 80);
  }

  next() {
    if (this.phase !== 'RESULT' || !this.result) return;
    const { state } = this.result;
    this.state = state;
    this.phase = 'RESOLVE';
    this.selected = this.target = this.action = this.result = null;
    this.refresh();
    this.place(true, () => {
      this.phase = state.winner ? 'FULL_TIME' : 'SELECT_PLAYER';
      this.refresh();
    });
  }

  end() {
    if (this.phase !== 'SELECT_PLAYER' && this.phase !== 'CHOOSE_ACTION') return;
    this.state = endTurn(this.state);
    this.selected = this.action = null;
    this.phase = 'SELECT_PLAYER';
    this.refresh();
  }

  restart() {
    window.clearInterval(this.timer);
    this.tweens.killAll();
    this.tweens.add({ targets: this.ring, alpha: 0.35, duration: 520, yoyo: true, repeat: -1 });
    this.state = kickoff('blue');
    this.selected = this.target = this.action = this.result = null;
    this.phase = 'SELECT_PLAYER';
    this.place(false);
    this.refresh();
  }

  // Put every token and the ball where the game state says they are.
  place(animate: boolean, done?: () => void) {
    const duration = animate ? 420 : 0;
    const go = (targets: Phaser.GameObjects.GameObject[], x: number, y: number) => {
      this.tweens.add({ targets, x, y, duration, ease: 'Cubic.easeInOut' });
    };
    this.state.players.forEach((p, i) => {
      const { x, y } = centre(p);
      go([this.tokens[i].body], x, y);
      go([this.tokens[i].shadow], x + 7, y + 13);
    });
    const spot = centre(this.state.ball);
    const held = this.state.ball.carrier !== null;
    this.flyBall(spot.x + (held ? 30 : 0), spot.y + (held ? 26 : 0), duration);
    if (done) this.time.delayedCall(duration + 30, done);
  }

  // Long passes and shots rise off the grass while the shadow stays on it.
  flyBall(x: number, y: number, duration: number) {
    const from = { ...this.spot };
    const height = Math.min(90, Math.hypot(x - from.x, y - from.y) * 0.22);
    const draw = (t: number) => {
      this.spot = { x: from.x + (x - from.x) * t, y: from.y + (y - from.y) * t };
      const lift = Math.sin(Math.PI * t) * height;
      const size = 36 + lift * 0.22;
      this.ball.setPosition(this.spot.x, this.spot.y - lift).setDisplaySize(size, size).setAngle(t * 360);
      this.ballShadow.setPosition(this.spot.x + 5, this.spot.y + 12).setAlpha(1 - lift / 180);
    };
    if (!duration || (from.x === x && from.y === y)) draw(1);
    else this.tweens.addCounter({ from: 0, to: 1, duration, ease: 'Sine.easeInOut', onUpdate: tw => draw(tw.getValue() ?? 1) });
  }

  drawMarks() {
    const g = this.marks.clear();
    const actor = this.player(this.selected);
    const cell = (q: Square, colour: number, alpha: number) => {
      const x = FIELD.x + q.x * CELL.w + 5, y = FIELD.y + q.y * CELL.h + 5;
      g.fillStyle(colour, alpha).fillRoundedRect(x, y, CELL.w - 10, CELL.h - 10, 14);
      g.lineStyle(3, colour, 0.95).strokeRoundedRect(x, y, CELL.w - 10, CELL.h - 10, 14);
    };
    g.lineStyle(1, 0xffffff, 0.1);
    for (let x = 1; x < COLS; x++) g.lineBetween(FIELD.x + x * CELL.w, FIELD.y, FIELD.x + x * CELL.w, FIELD.y + FIELD.h);
    for (let y = 1; y < ROWS; y++) g.lineBetween(FIELD.x, FIELD.y + y * CELL.h, FIELD.x + FIELD.w, FIELD.y + y * CELL.h);
    this.ring.setVisible(!!actor);
    if (!actor) return;
    const here = centre(actor);
    this.ring.setPosition(here.x, here.y);
    if (this.phase === 'CHOOSE_TARGET' && this.action === 'move') moveTargets(this.state, actor).forEach(q => cell(q, 0xf1ead2, 0.32));
    else if (this.phase === 'CHOOSE_TARGET') targets(this.state, actor, this.action as Action).forEach(q => cell(q, 0x7fd4ff, 0.5));
    if (this.phase === 'PREVIEW') {
      const from = centre(actor), to = centre(this.player(this.target)!);
      g.lineStyle(6, 0xffc627, 0.85).lineBetween(from.x, from.y, to.x, to.y);
    }
  }

  refresh() {
    const s = this.state, actor = this.player(this.selected), holder = carrier(s);
    const open = this.phase === 'SELECT_PLAYER' || this.phase === 'CHOOSE_ACTION';
    const choosing = this.phase === 'CHOOSE_ACTION' || this.phase === 'CHOOSE_TARGET';
    el('score-blue').textContent = String(s.score.blue);
    el('score-red').textContent = String(s.score.red);
    el('period').textContent = s.winner ? 'FULL TIME' : holder ? `${sideName(holder.side)} BALL` : 'LOOSE BALL';
    el('turn-label').textContent = sideName(s.active);
    el('turn-label').style.color = s.active === 'blue' ? '#8fb6d1' : '#d98b7d';

    button('move').disabled = !(choosing && actor && moveTargets(s, actor).length);
    for (const a of ['pass', 'shoot', 'tackle'] as Action[]) {
      button(a).disabled = !(choosing && actor && targets(s, actor, a).length);
    }
    button('cancel').hidden = this.phase !== 'CHOOSE_TARGET';
    button('end').disabled = !open;

    const stats = (p: Player) => {
      const t = STATS[p.role];
      return `${playerName(p)} · MOV ${t.move} PAS ${t.passing} FIN ${t.finishing} DEF ${t.defending} BAL ${t.control}`;
    };
    el('instruction').textContent =
      this.phase === 'FULL_TIME' ? `${sideName(s.winner!)} wins. Restart to play again.`
      : this.phase === 'CHOOSE_TARGET' ? (this.action === 'move' ? 'Tap a lit square.' : 'Tap a lit teammate.')
      : actor ? stats(actor)
      : s.moved ? 'Select a player to act, or end the turn.'
      : `${sideName(s.active)}: select a player.`;

    this.drawTray();
    this.drawMarks();
  }

  drawTray() {
    const tray = el('tray');
    const shown = ['PREVIEW', 'ROLLING', 'RESULT'].includes(this.phase);
    tray.hidden = !shown;
    if (!shown) return;
    const actor = this.player(this.selected)!, target = this.player(this.target)!;
    const line = (tag: string, cls: string, text: string) => {
      const node = document.createElement(tag);
      node.className = cls;
      node.textContent = text;
      return node;
    };
    const dice = document.createElement('div');
    dice.className = 'dice';
    const act = (text: string, id: string, run: () => void) => {
      const b = line('button', 'action-btn', text) as HTMLButtonElement;
      b.id = id;
      b.addEventListener('click', run);
      return b;
    };
    const buttons = line('div', 'tray-buttons', '');
    if (this.phase === 'PREVIEW') {
      const p = preview(this.state, actor, this.action as Action, target);
      dice.append(die(5, 'idle'));
      buttons.append(act('ROLL', 'roll', () => this.roll()), act('CANCEL', 'tray-cancel', () => this.cancel()));
      tray.replaceChildren(
        line('h2', '', `${(this.action as string).toUpperCase()} · ${playerName(actor)} → ${playerName(target)}`),
        dice, line('p', 'mods', p.lines.join(' · ')), line('p', 'odds', p.odds), buttons);
      return;
    }
    const rolling = this.phase === 'ROLLING';
    for (const d of this.result!.dice) {
      const box = line('div', 'die-box', '');
      const sum = `${d.value} ${d.bonus < 0 ? '-' : '+'} ${Math.abs(d.bonus)} = ${d.value + d.bonus}`;
      box.append(die(d.value, rolling ? 'rolling' : 'landed'), line('small', '', d.label), line('b', '', rolling ? '…' : sum));
      dice.append(box);
    }
    if (rolling) {
      tray.replaceChildren(line('h2', '', 'ROLLING…'), dice);
      return;
    }
    const r = this.result!;
    buttons.append(act('CONTINUE', 'continue', () => this.next()));
    const turn = r.state.winner ? 'Match over' : `${sideName(other(this.state.active))} to play`;
    tray.replaceChildren(line('h2', r.goal ? 'goal' : '', r.title), dice, line('p', 'mods', `${r.detail} ${turn}.`), buttons);
  }
}

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#28533d',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH, width: WIDTH, height: HEIGHT },
  scene: [PitchScene],
  render: { antialias: true, roundPixels: false }
});

el('restart').addEventListener('click', () => pitch?.restart());
for (const a of ['move', 'pass', 'shoot', 'tackle'] as const) el(a).addEventListener('click', () => pitch?.choose(a));
el('cancel').addEventListener('click', () => pitch?.cancel());
el('end').addEventListener('click', () => pitch?.end());
new ResizeObserver(() => {
  if (game.isBooted) { game.scale.getParentBounds(); game.scale.refresh(); }
}).observe(el('game'));
