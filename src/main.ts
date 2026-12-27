import './style.css';
import {
  STATS, carrier, endTurn, kickoff, move, moveTargets, playerName, preview, resolve, rollDie, sideName, targets
} from './rules';
import type { Action, Player, Result, Side, Square, State } from './rules';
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

// Vibration works on Android. iPhone browsers do not offer it, so this does nothing there.
const buzz = (pattern: number | number[]) => { if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(pattern); };

class Game {
  state: State = kickoff('blue');
  phase: Phase = 'SELECT_PLAYER';
  selected: number | null = null;
  action: 'move' | Action | null = null;
  target: number | null = null;
  result: Result | null = null;
  table: Table;
  autoFlip = true;
  lastTurn = '';

  constructor() {
    this.table = new Table(el('game'), this.state, import.meta.env.BASE_URL, q => this.tap(q));
    try { this.autoFlip = localStorage.getItem('touchline-flip') !== 'off'; } catch { /* storage blocked */ }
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
          buzz(20);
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
      buzz(12);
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
    const result = resolve(this.state, this.selected!, this.action as Action, this.target!, rollDie);
    this.result = result;
    this.phase = 'ROLLING';
    this.refresh();
    const sides = [...new Set(result.dice.map(d => d.side))];
    for (const side of sides) el(`dice-${side}`).replaceChildren(die(rollDie(), 'rolling'));
    for (let i = 0; i < 9; i++) {
      await this.table.wait(100);
      if (this.result !== result) return;
      buzz(12);
      document.querySelectorAll<HTMLElement>('.die.rolling').forEach(d => { d.dataset.v = String(rollDie()); });
    }
    for (const side of sides) {
      const mine = result.dice.filter(d => d.side === side);
      el(`dice-${side}`).replaceChildren(...mine.map(d => die(d.value, mine.length > 1 ? 'landed small' : 'landed')));
      el(`sum-${side}`).textContent = mine
        .map((d, i) => (i ? `then ${d.value}` : `${d.value}${d.bonus < 0 ? '-' : '+'}${Math.abs(d.bonus)}=${d.value + d.bonus}`))
        .join('\n');
    }
    buzz(result.goal ? [90, 50, 90, 50, 220] : 45);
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
    this.refresh(before);
    if (action === 'shoot') await this.table.shoot(side === 'blue' ? 1 : -1, goal, target);
    else if (action === 'pass') await this.table.pass(target);
    else await this.table.lunge(actor, target);
    await this.table.settle(state);
    if (goal) buzz([60, 40, 160]);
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
    this.lastTurn = '';
    for (const side of ['blue', 'red']) {
      el(`dice-${side}`).replaceChildren(die(1, 'idle'));
      el(`sum-${side}`).textContent = '';
    }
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

  toggleFlip() {
    this.autoFlip = !this.autoFlip;
    try { localStorage.setItem('touchline-flip', this.autoFlip ? 'on' : 'off'); } catch { /* storage blocked */ }
    buzz(12);
    this.refresh();
  }

  // A large "your turn" banner each time the turn changes hands.
  announce(side: Side) {
    const banner = el('banner');
    banner.textContent = `${sideName(side)}'S TURN`;
    banner.className = side;
    void banner.offsetWidth; // restart the animation
    banner.classList.add('show');
    buzz([30, 60, 30]);
  }

  refresh(shown: State = this.state) {
    const s = shown, actor = this.player(this.selected), holder = carrier(s);
    const open = this.phase === 'SELECT_PLAYER' || this.phase === 'CHOOSE_ACTION';
    const choosing = this.phase === 'CHOOSE_ACTION' || this.phase === 'CHOOSE_TARGET';

    if (this.phase !== 'RESOLVE') {
      this.table.face(s, this.autoFlip);
      if (!s.winner && this.lastTurn !== s.active) {
        this.lastTurn = s.active;
        this.announce(s.active);
      }
    }
    document.body.dataset.turn = s.active;
    el('turn-label').textContent = s.winner ? `${sideName(s.winner)} WINS` : `${sideName(s.active)}'S TURN`;
    el('period').textContent = s.winner ? 'FULL TIME' : holder ? `${sideName(holder.side)} HAS THE BALL` : 'LOOSE BALL';
    el('flip').textContent = this.autoFlip ? 'Flip: on' : 'Flip: off';

    for (const side of ['blue', 'red'] as Side[]) {
      const mine = !s.winner && s.active === side;
      el(`score-${side}`).textContent = String(s.score[side]);
      el(`card-${side}`).classList.toggle('active', mine);
      const ready = mine && this.phase === 'PREVIEW';
      button(`dice-${side}`).disabled = !ready;
      el(`status-${side}`).textContent = s.winner ? (s.winner === side ? 'WINNER' : 'FULL TIME') : !mine ? 'WAIT' : ready ? 'TAP DICE' : 'PLAY';
      if (ready) {
        el(`dice-${side}`).replaceChildren(die(5));
        el(`sum-${side}`).textContent = '';
      }
    }

    const text = (id: string, value: string) => { el(id).textContent = value; };
    const show = (id: string, visible: boolean) => { el(id).hidden = !visible; };
    const stats = (p: Player) => {
      const t = STATS[p.role];
      return `MOV ${t.move} · PAS ${t.passing} · FIN ${t.finishing} · DEF ${t.defending} · BAL ${t.control}`;
    };

    const acting = this.phase === 'SELECT_PLAYER' || choosing;
    for (const id of ['move', 'pass', 'shoot', 'tackle', 'end']) show(id, acting || this.phase === 'RESOLVE' || this.phase === 'FULL_TIME');
    show('cancel', this.phase === 'CHOOSE_TARGET' || this.phase === 'PREVIEW');
    show('roll', this.phase === 'PREVIEW');
    show('continue', this.phase === 'RESULT');
    button('move').disabled = !(choosing && actor && moveTargets(s, actor).length);
    for (const a of ['pass', 'shoot', 'tackle'] as Action[]) button(a).disabled = !(choosing && actor && targets(s, actor, a).length);
    button('end').disabled = !open;

    if (this.phase === 'PREVIEW') {
      const target = this.player(this.target)!;
      const p = preview(this.state, actor!, this.action as Action, target);
      text('headline', `${(this.action as string).toUpperCase()} → ${playerName(target)}`);
      text('detail', `${p.odds}  (${p.lines.slice(0, 3).join(', ')})`);
    } else if (this.phase === 'ROLLING') {
      text('headline', 'ROLLING…');
      text('detail', '');
    } else if (this.phase === 'RESULT') {
      text('headline', this.result!.title);
      text('detail', this.result!.detail);
    } else if (this.phase !== 'RESOLVE') {
      text('headline', s.winner ? `${sideName(s.winner)} wins the match`
        : this.phase === 'CHOOSE_TARGET' ? (this.action === 'move' ? 'Tap a lit square' : 'Tap a lit teammate')
        : actor ? playerName(actor)
        : s.moved ? 'Pick a player to act, or end turn' : `${sideName(s.active)}: tap one of your players`);
      text('detail', s.winner ? 'Restart to play again.' : actor ? stats(actor) : '');
    }
    this.drawMarks();
  }
}

const game = new Game();
el('restart').addEventListener('click', () => game.restart());
for (const a of ['move', 'pass', 'shoot', 'tackle'] as const) el(a).addEventListener('click', () => game.choose(a));
el('cancel').addEventListener('click', () => game.cancel());
el('end').addEventListener('click', () => game.end());
el('roll').addEventListener('click', () => void game.roll());
el('continue').addEventListener('click', () => void game.next());
for (const side of ['blue', 'red']) el(`dice-${side}`).addEventListener('click', () => void game.roll());
el('flip').addEventListener('click', () => game.toggleFlip());
// Used by the browser smoke test.
Object.assign(window, { touchline: game });
