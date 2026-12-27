import './style.css';
import {
  STATS, carrier, endTurn, kickoff, move, moveTargets, playerName, preview, resolve, rollDie, sideName, targets
} from './rules';
import type { Action, Player, Result, Side, Square, State } from './rules';
import { Table } from './scene';
import { plan } from './cpu';
import { setupMenu } from './menu';
import { COLOURS, loadSettings } from './settings';
import type { Settings } from './settings';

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
  settings: Settings = loadSettings();
  // False until a match is started from the menu.
  live = false;
  thinking = false;

  constructor() {
    this.table = new Table(el('game'), this.state, import.meta.env.BASE_URL, q => { if (!this.locked()) this.tap(q); });
    try { this.autoFlip = localStorage.getItem('touchline-flip') !== 'off'; } catch { /* storage blocked */ }
    this.refresh();
  }

  // True while the computer is playing, so taps cannot interfere.
  locked() { return this.settings.mode === 'cpu' && this.state.active === 'red' && !this.state.winner; }

  name(side: Side) { return this.settings.mode === 'cpu' ? (side === 'blue' ? 'YOU' : 'CPU') : sideName(side); }

  words(text: string) {
    return this.settings.mode === 'cpu' ? text.replace(/NORTH/g, 'YOUR').replace(/SOUTH/g, 'CPU') : text;
  }

  start(settings: Settings) {
    this.settings = settings;
    const root = document.documentElement.style;
    for (const side of ['blue', 'red'] as Side[]) {
      const colour = COLOURS[settings.colours[side]];
      root.setProperty(`--${side}-light`, colour.light);
      root.setProperty(`--${side}-dark`, colour.dark);
      el(`card-${side}`).querySelector('.who span')!.textContent = this.name(side);
    }
    this.table.setColours(this.state, { blue: COLOURS[settings.colours.blue].hex, red: COLOURS[settings.colours.red].hex });
    this.live = true;
    this.restart();
  }

  // The computer's turn, at a pace a person can follow. A restart drops these waits, which ends it.
  async cpuTurn() {
    if (this.thinking || !this.live || !this.locked() || this.phase !== 'SELECT_PLAYER') return;
    this.thinking = true;
    await this.table.wait(1400);
    const choice = plan(this.state);
    if (choice.move) {
      this.selected = choice.move.id;
      this.action = 'move';
      this.phase = 'CHOOSE_TARGET';
      this.refresh();
      await this.table.wait(700);
      this.state = move(this.state, choice.move.id, choice.move.to);
      this.phase = 'CHOOSE_ACTION';
      this.action = null;
      this.refresh();
      await this.table.settle(this.state);
    }
    if (choice.act) {
      this.selected = choice.act.id;
      this.action = choice.act.action;
      this.target = choice.act.target;
      this.phase = 'PREVIEW';
      this.refresh();
      await this.table.wait(1100);
      await this.roll();
      await this.table.wait(1600);
      this.thinking = false;
      await this.next();
    } else {
      await this.table.wait(500);
      this.thinking = false;
      this.phase = 'SELECT_PLAYER';
      this.end();
    }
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
    const thrown = this.table.throwDice(result.dice.map(d => ({ value: d.value, side: d.side })));
    const sides = [...new Set(result.dice.map(d => d.side))];
    for (const side of sides) el(`dice-${side}`).replaceChildren(die(rollDie(), 'rolling'));
    for (let i = 0; i < 9; i++) {
      await this.table.wait(100);
      if (this.result !== result) return;
      buzz(12);
      document.querySelectorAll<HTMLElement>('.die.rolling').forEach(d => { d.dataset.v = String(rollDie()); });
    }
    await thrown;
    if (this.result !== result) return;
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
    this.table.hideDice();
    this.refresh(before);
    if (goal) this.banner('GOAL!', side);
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
    this.state = { ...kickoff('blue'), target: this.settings.goals };
    this.lastTurn = '';
    this.thinking = false;
    for (const side of ['blue', 'red']) {
      el(`dice-${side}`).replaceChildren(die(1, 'idle'));
      el(`sum-${side}`).textContent = '';
    }
    this.selected = this.target = this.action = this.result = null;
    this.phase = 'SELECT_PLAYER';
    this.table.intro(this.state);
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
    this.banner(this.name(side) === 'YOU' ? 'YOUR TURN' : `${this.name(side)}'S TURN`, side);
  }

  banner(message: string, side: Side) {
    const banner = el('banner');
    banner.textContent = message;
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
      this.table.face(s, this.autoFlip && this.settings.mode === 'pvp');
      if (this.live && !s.winner && this.lastTurn !== s.active) {
        this.lastTurn = s.active;
        el('sum-blue').textContent = el('sum-red').textContent = '';
        this.announce(s.active);
      }
    }
    const you = (side: Side) => this.name(side) === 'YOU';
    const cpu = this.settings.mode === 'cpu' && s.active === 'red' && !s.winner;
    document.body.dataset.turn = s.active;
    document.body.dataset.cpu = String(cpu);
    el('turn-label').textContent = s.winner ? `${this.name(s.winner)} ${you(s.winner) ? 'WIN' : 'WINS'}`
      : you(s.active) ? 'YOUR TURN' : `${this.name(s.active)}'S TURN`;
    el('period').textContent = s.winner ? 'FULL TIME' : holder ? `${this.name(holder.side)} ${you(holder.side) ? 'HAVE' : 'HAS'} THE BALL` : 'LOOSE BALL';
    el('flip').hidden = this.settings.mode === 'cpu';
    el('flip').textContent = this.autoFlip ? 'Flip: on' : 'Flip: off';

    for (const side of ['blue', 'red'] as Side[]) {
      const mine = !s.winner && s.active === side;
      el(`score-${side}`).textContent = String(s.score[side]);
      el(`card-${side}`).classList.toggle('active', mine);
      const ready = mine && this.phase === 'PREVIEW' && !cpu;
      button(`dice-${side}`).disabled = !ready;
      el(`status-${side}`).textContent = s.winner ? (s.winner === side ? 'WINNER' : 'FULL TIME') : !mine ? 'WAIT' : ready ? 'TAP DICE' : cpu ? 'THINKING' : 'PLAY';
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
      text('headline', `${(this.action as string).toUpperCase()} → ${this.words(playerName(target))}`);
      text('detail', `${p.odds}  (${p.lines.slice(0, 3).join(', ')})`);
    } else if (this.phase === 'ROLLING') {
      text('headline', 'ROLLING…');
      text('detail', '');
    } else if (this.phase === 'RESULT') {
      text('headline', this.result!.title);
      text('detail', this.words(this.result!.detail));
    } else if (this.phase !== 'RESOLVE') {
      text('headline', s.winner ? `${this.name(s.winner)} ${you(s.winner) ? 'win' : 'wins'} the match`
        : cpu ? 'CPU is playing…'
        : this.phase === 'CHOOSE_TARGET' ? (this.action === 'move' ? 'Tap a lit square' : 'Tap a lit teammate')
        : actor ? this.words(playerName(actor))
        : s.moved ? 'Pick a player to act, or end turn' : `${you(s.active) ? 'Your turn' : this.name(s.active)}: tap one of your players`);
      text('detail', s.winner ? 'Restart to play again.' : actor && !cpu ? stats(actor) : '');
    }
    this.drawMarks();
    if (cpu && this.phase === 'SELECT_PLAYER') queueMicrotask(() => void this.cpuTurn());
  }
}

const game = new Game();
// Buttons do nothing while the computer is playing.
const press = (id: string, act: () => unknown) => el(id).addEventListener('click', () => { if (!game.locked()) void act(); });
for (const a of ['move', 'pass', 'shoot', 'tackle'] as const) press(a, () => game.choose(a));
press('cancel', () => game.cancel());
press('end', () => game.end());
press('roll', () => game.roll());
press('continue', () => game.next());
for (const side of ['blue', 'red']) press(`dice-${side}`, () => game.roll());
el('restart').addEventListener('click', () => game.restart());
el('flip').addEventListener('click', () => game.toggleFlip());
const menu = setupMenu(s => { game.table.paused = false; game.start(s); }, () => { game.table.paused = false; });
el('home').addEventListener('click', () => { game.table.paused = true; menu.open(); });
menu.open();
// Used by the browser smoke test.
Object.assign(window, { touchline: game });
