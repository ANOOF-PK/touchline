import './style.css';
import {
  STATS, carrier, endTurn, kickoff, move, moveTargets, other, playerName, preview, resolve, rollDie, sideName, targets
} from './rules';
import type { Action, Player, Result, Square, State } from './rules';
import { Table } from './scene';

// KICKOFF is instant; RESOLVE and END_TURN happen when the result is dismissed.
type Phase = 'SELECT_PLAYER' | 'CHOOSE_ACTION' | 'CHOOSE_TARGET' | 'PREVIEW' | 'ROLLING' | 'RESULT' | 'RESOLVE' | 'FULL_TIME';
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

class Game {
  state: State = kickoff('blue');
  phase: Phase = 'SELECT_PLAYER';
  selected: number | null = null;
  action: 'move' | Action | null = null;
  target: number | null = null;
  result: Result | null = null;
  table: Table;

  constructor() {
    this.table = new Table(el('game'), this.state, import.meta.env.BASE_URL, q => this.tap(q));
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
          void this.table.settle(this.state);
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

  async roll() {
    if (this.phase !== 'PREVIEW') return;
    // The dice are thrown once, here. Everything after this only shows the result.
    this.result = resolve(this.state, this.selected!, this.action as Action, this.target!, rollDie);
    this.phase = 'ROLLING';
    this.refresh();
    await this.table.throwDice(this.result.dice.map(d => d.value));
    this.phase = 'RESULT';
    this.refresh();
  }

  async next() {
    if (this.phase !== 'RESULT' || !this.result) return;
    const { state, goal } = this.result;
    const before = this.state, actor = this.selected!, action = this.action as Action;
    const target = this.player(this.target)!;
    const side = this.player(actor)!.side;
    this.state = state;
    this.phase = 'RESOLVE';
    this.selected = this.target = this.action = this.result = null;
    this.table.hideDice();
    this.refresh(before);
    if (action === 'shoot') await this.table.shoot(side === 'blue' ? 1 : -1, goal, target);
    else if (action === 'pass') await this.table.pass(target);
    else await this.table.lunge(actor, target);
    await this.table.settle(state);
    this.phase = state.winner ? 'FULL_TIME' : 'SELECT_PLAYER';
    this.refresh();
  }

  end() {
    if (this.phase !== 'SELECT_PLAYER' && this.phase !== 'CHOOSE_ACTION') return;
    this.state = endTurn(this.state);
    this.selected = this.action = null;
    this.phase = 'SELECT_PLAYER';
    this.refresh();
  }

  restart() {
    this.table.clear();
    this.state = kickoff('blue');
    this.selected = this.target = this.action = this.result = null;
    this.phase = 'SELECT_PLAYER';
    this.table.snap(this.state);
    this.refresh();
  }

  drawMarks() {
    const actor = this.player(this.selected);
    if (!actor) return this.table.mark({});
    const choosing = this.phase === 'CHOOSE_TARGET';
    this.table.mark({
      selected: actor,
      moves: choosing && this.action === 'move' ? moveTargets(this.state, actor) : [],
      targets: choosing && this.action !== 'move' ? targets(this.state, actor, this.action as Action) : [],
      line: this.phase === 'PREVIEW' ? [actor, this.player(this.target)!] : undefined
    });
  }

  refresh(shown: State = this.state) {
    const s = shown, actor = this.player(this.selected), holder = carrier(s);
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
    const shown = this.phase === 'PREVIEW' || this.phase === 'RESULT';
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
      buttons.append(act('ROLL', 'roll', () => void this.roll()), act('CANCEL', 'tray-cancel', () => this.cancel()));
      tray.replaceChildren(
        line('h2', '', `${(this.action as string).toUpperCase()} · ${playerName(actor)} → ${playerName(target)}`),
        dice, line('p', 'mods', p.lines.join(' · ')), line('p', 'odds', p.odds), buttons);
      return;
    }
    for (const d of this.result!.dice) {
      const box = line('div', 'die-box', '');
      const sum = `${d.value} ${d.bonus < 0 ? '-' : '+'} ${Math.abs(d.bonus)} = ${d.value + d.bonus}`;
      box.append(die(d.value), line('small', '', d.label), line('b', '', sum));
      dice.append(box);
    }
    const r = this.result!;
    buttons.append(act('CONTINUE', 'continue', () => void this.next()));
    const turn = r.state.winner ? 'Match over' : `${sideName(other(this.state.active))} to play`;
    tray.replaceChildren(line('h2', r.goal ? 'goal' : '', r.title), dice, line('p', 'mods', `${r.detail} ${turn}.`), buttons);
  }
}

const game = new Game();
el('restart').addEventListener('click', () => game.restart());
for (const a of ['move', 'pass', 'shoot', 'tackle'] as const) el(a).addEventListener('click', () => game.choose(a));
el('cancel').addEventListener('click', () => game.cancel());
el('end').addEventListener('click', () => game.end());
// Used by the browser smoke test.
Object.assign(window, { touchline: game });
