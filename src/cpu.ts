// The computer opponent. It looks ahead with its own practice rolls; the real dice are thrown separately.
import { COLS, carrier, endTurn, move, moveTargets, range, resolve, rollDie, targets } from './rules.ts';
import type { Action, Player, Side, Square, State } from './rules.ts';

export type Plan = {
  move?: { id: number; to: Square };
  act?: { id: number; action: Action; target: number };
};

const columnsOut = (p: Player) => (p.side === 'blue' ? COLS - p.x : p.x + 1);
const distance = (a: Square, b: Square) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

// Higher is better for `me`.
export function evaluate(s: State, me: Side): number {
  const them: Side = me === 'blue' ? 'red' : 'blue';
  let value = (s.score[me] - s.score[them]) * 2000;
  if (s.winner) return value + (s.winner === me ? 1e5 : -1e5);
  const holder = carrier(s);
  if (holder) {
    const sign = holder.side === me ? 1 : -1;
    const out = columnsOut(holder);
    const pressure = s.players.filter(p => p.side !== holder.side && range(p, holder) === 1).length;
    value += sign * (260 + (COLS - out) * 18 + (out <= 4 ? (5 - out) * 45 : 0) - Math.min(2, pressure) * 40);
  } else {
    const nearest = (side: Side) => Math.min(...s.players.filter(p => p.side === side).map(p => distance(p, s.ball)));
    value += (nearest(them) - nearest(me)) * 30 + (s.active === me ? 60 : -60);
  }
  // Keep the keeper central and in front of the goal.
  const keeper = s.players.find(p => p.side === me && p.role === 'GK')!;
  value -= Math.abs(keeper.y - 3) * 6;
  return value;
}

export function plan(s: State, samples = 30): Plan {
  const me = s.active;
  const mine = s.players.filter(p => p.side === me);
  const options: { state: State; move?: Plan['move'] }[] = [{ state: s }];
  for (const p of mine) {
    for (const to of moveTargets(s, p)) options.push({ state: move(s, p.id, to), move: { id: p.id, to } });
  }
  let best: Plan = {}, top = -Infinity;
  const consider = (value: number, choice: Plan) => {
    const scored = value + Math.random() * 8;
    if (scored > top) { top = scored; best = choice; }
  };
  for (const option of options) {
    consider(evaluate(endTurn(option.state), me), { move: option.move });
    for (const p of option.state.players.filter(q => q.side === me)) {
      for (const action of ['pass', 'shoot', 'tackle'] as Action[]) {
        for (const t of targets(option.state, p, action)) {
          let total = 0;
          for (let i = 0; i < samples; i++) total += evaluate(resolve(option.state, p.id, action, t.id, rollDie).state, me);
          consider(total / samples, { move: option.move, act: { id: p.id, action, target: t.id } });
        }
      }
    }
  }
  return best;
}
