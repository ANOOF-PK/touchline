import Phaser from 'phaser';
import './style.css';
import {
  COLS, ROWS, STATS, carrier, endTurn, kickoff, move, moveTargets, other, playerName, preview, resolve, rollDie, sideName, targets
} from './rules';
import type { Action, Player, Result, Square, State } from './rules';

// KICKOFF is instant; RESOLVE and END_TURN happen when the result is dismissed.
type Phase = 'SELECT_PLAYER' | 'CHOOSE_ACTION' | 'CHOOSE_TARGET' | 'PREVIEW' | 'ROLLING' | 'RESULT' | 'RESOLVE' | 'FULL_TIME';
type Token = { body: Phaser.GameObjects.Image; shadow: Phaser.GameObjects.Arc };

const WIDTH = 1000;
const HEIGHT = 600;
const FIELD = { x: 35, y: 35, w: 930, h: 530 };
const CELL = { w: FIELD.w / COLS, h: FIELD.h / ROWS };
const FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const centre = (q: Square) => ({ x: FIELD.x + (q.x + 0.5) * CELL.w, y: FIELD.y + (q.y + 0.5) * CELL.h });
const el = (id: string) => document.getElementById(id)!;
const button = (id: string) => el(id) as HTMLButtonElement;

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
    this.drawField();
    this.marks = this.add.graphics().setDepth(1);
    this.tokens = this.state.players.map(p => ({
      shadow: this.add.circle(0, 0, 33, 0x07110d, 0.35).setDepth(2),
      body: this.add.image(0, 0, `${p.side}-${p.number}`).setDisplaySize(68, 68).setDepth(4)
    }));
    this.ball = this.add.image(0, 0, 'ball').setDisplaySize(30, 30).setDepth(6);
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
        document.querySelectorAll('.die').forEach(d => { d.textContent = FACES[rollDie() - 1]; });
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
      go([this.tokens[i].shadow], x + 3, y + 5);
    });
    const spot = centre(this.state.ball);
    const held = this.state.ball.carrier !== null;
    go([this.ball], spot.x + (held ? 27 : 0), spot.y + (held ? 22 : 0));
    if (done) this.time.delayedCall(duration + 30, done);
  }

  drawMarks() {
    const g = this.marks.clear();
    const actor = this.player(this.selected);
    const cell = (q: Square, colour: number, alpha: number) => {
      g.fillStyle(colour, alpha).fillRoundedRect(FIELD.x + q.x * CELL.w + 4, FIELD.y + q.y * CELL.h + 4, CELL.w - 8, CELL.h - 8, 8);
    };
    g.lineStyle(1, 0xf1ead2, 0.18);
    for (let x = 1; x < COLS; x++) g.lineBetween(FIELD.x + x * CELL.w, FIELD.y, FIELD.x + x * CELL.w, FIELD.y + FIELD.h);
    for (let y = 1; y < ROWS; y++) g.lineBetween(FIELD.x, FIELD.y + y * CELL.h, FIELD.x + FIELD.w, FIELD.y + y * CELL.h);
    if (!actor) return;
    cell(actor, 0xffc627, 0.55);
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
      dice.append(line('span', 'die idle', FACES[4]));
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
      box.append(line('span', 'die', FACES[d.value - 1]), line('small', '', d.label), line('b', '', rolling ? '…' : sum));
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
    g.fillRect(FIELD.x - 22, midY - 88, 22, 176);
    g.fillRect(right, midY - 88, 22, 176);
    g.lineStyle(3, 0xf1ead2, 0.95);
    g.strokeRect(FIELD.x, FIELD.y, FIELD.w, FIELD.h);
    g.lineBetween(WIDTH / 2, FIELD.y, WIDTH / 2, bottom);
    g.strokeCircle(WIDTH / 2, midY, 82);
    g.strokeRect(FIELD.x, midY - 145, 150, 290);
    g.strokeRect(right - 150, midY - 145, 150, 290);
    g.strokeRect(FIELD.x, midY - 88, 62, 176);
    g.strokeRect(right - 62, midY - 88, 62, 176);
    g.fillStyle(0xf1ead2, 1).fillCircle(WIDTH / 2, midY, 4);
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
