// Pure game rules. No Phaser or DOM, and every die comes from the `roll` argument.
export type Side = 'blue' | 'red';
export type Role = 'GK' | 'DF' | 'MF' | 'FW';
export type Action = 'pass' | 'shoot' | 'tackle';
export type Square = { x: number; y: number };
export type Player = Square & { id: number; side: Side; number: number; role: Role };
export type State = {
  players: Player[];
  ball: Square & { carrier: number | null };
  active: Side;
  score: Record<Side, number>;
  moved: boolean;
  winner: Side | null;
  // True until the ball is first played; it is shown on the centre spot.
  atKickoff: boolean;
  // Goals needed to win; GOALS_TO_WIN when not set.
  target?: number;
};
export type Roll = () => number;
export type Die = { label: string; value: number; bonus: number; side: Side };
export type Result = { state: State; dice: Die[]; title: string; detail: string; goal: boolean };

export const COLS = 10;
export const ROWS = 7;
export const GOALS_TO_WIN = 3;
export const KEEPER_BONUS = 3;
export const STATS: Record<Role, { move: number; passing: number; finishing: number; defending: number; control: number }> = {
  GK: { move: 1, passing: 2, finishing: 1, defending: 1, control: 1 },
  DF: { move: 2, passing: 2, finishing: 1, defending: 3, control: 2 },
  MF: { move: 3, passing: 3, finishing: 2, defending: 2, control: 2 },
  FW: { move: 3, passing: 2, finishing: 3, defending: 1, control: 3 }
};

export const sideName = (side: Side) => (side === 'blue' ? 'NORTH' : 'SOUTH');
export const other = (side: Side): Side => (side === 'blue' ? 'red' : 'blue');
export const playerName = (p: Player) => `${sideName(p.side)} ${p.number} (${p.role})`;
export const rollDie: Roll = () => 1 + Math.floor(Math.random() * 6);

const ROLES: Role[] = ['GK', 'DF', 'DF', 'MF', 'MF', 'FW'];
// Blue positions; red is mirrored. The last one is the forward.
const FORMATION = [[0, 3], [2, 1], [2, 5], [3, 2], [3, 4], [4, 3]];

export function kickoff(side: Side, score: Record<Side, number> = { blue: 0, red: 0 }): State {
  const players: Player[] = (['blue', 'red'] as Side[]).flatMap((team, t) =>
    FORMATION.map(([x, y], i) => ({
      id: t * 6 + i, side: team, number: i + 1, role: ROLES[i],
      x: team === 'blue' ? x : COLS - 1 - x, y
    })));
  const forward = players.find(p => p.side === side && p.role === 'FW')!;
  return { players, ball: { x: forward.x, y: forward.y, carrier: forward.id }, active: side, score, moved: false, winner: null, atKickoff: true };
}

export const playerAt = (s: State, q: Square) => s.players.find(p => p.x === q.x && p.y === q.y);
export const carrier = (s: State) => s.players.find(p => p.id === s.ball.carrier);
const onBoard = (q: Square) => q.x >= 0 && q.x < COLS && q.y >= 0 && q.y < ROWS;
const steps = (a: Square, b: Square) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export const range = (a: Square, b: Square) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

export function moveTargets(s: State, p: Player): Square[] {
  if (s.moved || s.winner || p.side !== s.active) return [];
  const out: Square[] = [];
  for (let x = 0; x < COLS; x++) {
    for (let y = 0; y < ROWS; y++) {
      const q = { x, y };
      const keeperZone = p.side === 'blue' ? x <= 1 : x >= COLS - 2;
      if (playerAt(s, q) || steps(p, q) > STATS[p.role].move || (p.role === 'GK' && !keeperZone)) continue;
      out.push(q);
    }
  }
  return out;
}

export function move(s: State, id: number, to: Square): State {
  const p = s.players.find(q => q.id === id)!;
  if (!moveTargets(s, p).some(q => q.x === to.x && q.y === to.y)) throw new Error('Illegal move');
  const players = s.players.map(q => (q.id === id ? { ...q, x: to.x, y: to.y } : q));
  const picksUp = s.ball.carrier === id || (s.ball.carrier === null && s.ball.x === to.x && s.ball.y === to.y);
  const atKickoff = s.atKickoff && s.ball.carrier !== id;
  return { ...s, players, moved: true, atKickoff, ball: picksUp ? { x: to.x, y: to.y, carrier: id } : s.ball };
}

// Columns from the goal being attacked: 1 is the column touching the goal line.
const columnsOut = (p: Player) => (p.side === 'blue' ? COLS - p.x : p.x + 1);
export function shotQuality(p: Player): number {
  const central = p.y >= 1 && p.y <= ROWS - 2;
  return columnsOut(p) <= 2 ? (central ? 2 : 1) : central ? 0 : -1;
}

export function passPenalties(s: State, from: Player, to: Player) {
  const gap = range(from, to);
  const distance = gap <= 2 ? 0 : gap <= 4 ? 1 : 2;
  const dx = to.x - from.x, dy = to.y - from.y;
  const beside = s.players.filter(o => {
    if (o.side === from.side) return false;
    const t = ((o.x - from.x) * dx + (o.y - from.y) * dy) / (dx * dx + dy * dy);
    return t > 0 && t < 1 && Math.hypot(from.x + t * dx - o.x, from.y + t * dy - o.y) <= 0.75;
  }).length;
  return { distance, interception: Math.min(2, beside) };
}

export function targets(s: State, p: Player, action: Action): Player[] {
  if (s.winner || p.side !== s.active) return [];
  const holder = carrier(s);
  if (action === 'tackle') {
    return holder && holder.side !== p.side && range(p, holder) === 1 ? [holder] : [];
  }
  if (holder?.id !== p.id) return [];
  if (action === 'pass') return s.players.filter(q => q.side === p.side && q.id !== p.id);
  return columnsOut(p) <= 4 ? [s.players.find(q => q.side !== p.side && q.role === 'GK')!] : [];
}

// Share of the 36 two-dice (or 6 one-die) results, as a percentage.
const chance = (wins: number, total: number) => `${Math.round((wins / total) * 100)}%`;
function versus(a: number, b: number) {
  let win = 0, tie = 0;
  for (let i = 1; i <= 6; i++) for (let j = 1; j <= 6; j++) {
    if (i + a > j + b) win++; else if (i + a === j + b) tie++;
  }
  return { win: chance(win, 36), tie: chance(tie, 36), lose: chance(36 - win - tie, 36) };
}

export function preview(s: State, p: Player, action: Action, t: Player): { lines: string[]; odds: string } {
  if (action === 'pass') {
    const { distance, interception } = passPenalties(s, p, t);
    const bonus = STATS[p.role].passing - distance - interception;
    const count = (min: number, max: number) => [1, 2, 3, 4, 5, 6].filter(d => d + bonus >= min && d + bonus <= max).length;
    return {
      lines: [`Passing +${STATS[p.role].passing}`, `Distance -${distance}`, `Interception -${interception}`, `6+ accurate, 4-5 contested`],
      odds: `Accurate ${chance(count(6, 99), 6)} · Contested ${chance(count(4, 5), 6)} · Miss ${chance(count(-99, 3), 6)}`
    };
  }
  if (action === 'shoot') {
    const quality = shotQuality(p);
    const o = versus(STATS[p.role].finishing + quality, KEEPER_BONUS);
    return {
      lines: [`Finishing +${STATS[p.role].finishing}`, `Shot quality ${quality >= 0 ? '+' : ''}${quality}`, `Keeper +${KEEPER_BONUS}`],
      odds: `Goal ${o.win} · Tie ${o.tie} · Save ${o.lose}`
    };
  }
  const o = versus(STATS[p.role].defending, STATS[t.role].control);
  return {
    lines: [`Defending +${STATS[p.role].defending}`, `Their ball control +${STATS[t.role].control}`],
    odds: `Win ball ${o.win} · Loose ${o.tie} · Beaten ${o.lose}`
  };
}

const give = (s: State, p: Player): State => ({ ...s, ball: { x: p.x, y: p.y, carrier: p.id } });
const loose = (s: State, q: Square): State => ({ ...s, ball: { x: q.x, y: q.y, carrier: null } });

// Nearest square with no player on it; ties go towards `forward`.
function freeSquare(s: State, from: Square, forward: number): Square {
  const all: Square[] = [];
  for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) if (!playerAt(s, { x, y })) all.push({ x, y });
  return all.sort((a, b) => steps(a, from) - steps(b, from) || (b.x - a.x) * forward || a.y - b.y)[0];
}

// 1 forward, 2 back, 3 left, 4 right, 5-6 stays (from the attacker's point of view).
function scatter(s: State, from: Square, side: Side, die: number): Square {
  const f = side === 'blue' ? 1 : -1;
  const [dx, dy] = [[f, 0], [-f, 0], [0, -f], [0, f], [0, 0], [0, 0]][die - 1];
  const to = { x: from.x + dx, y: from.y + dy };
  return freeSquare(s, onBoard(to) ? to : from, f);
}

export function resolve(s: State, id: number, action: Action, targetId: number, roll: Roll): Result {
  const p = s.players.find(q => q.id === id)!;
  const t = targets(s, p, action).find(q => q.id === targetId);
  if (!t) throw new Error('Illegal action');
  const dice: Die[] = [];
  const throwDie = (label: string, bonus = 0, side: Side = p.side) => {
    const value = roll();
    dice.push({ label, value, bonus, side });
    return value + bonus;
  };
  let next = s, title = '', detail = '', goal = false;

  if (action === 'pass') {
    const { distance, interception } = passPenalties(s, p, t);
    const total = throwDie(`${playerName(p)} pass`, STATS[p.role].passing - distance - interception);
    if (total >= 6) {
      next = give(s, t); title = 'ACCURATE PASS'; detail = `${playerName(t)} has it.`;
    } else if (total >= 4) {
      const marker = s.players.filter(q => q.side !== p.side)
        .sort((a, b) => steps(a, t) - steps(b, t) || a.id - b.id)[0];
      const mine = throwDie(`${playerName(t)} control`, STATS[t.role].control);
      const theirs = throwDie(`${playerName(marker)} challenge`, STATS[marker.role].defending, marker.side);
      if (mine > theirs) { next = give(s, t); title = 'PASS HELD'; detail = `${playerName(t)} wins the contest.`; }
      else if (theirs > mine) { next = give(s, marker); title = 'INTERCEPTED'; detail = `${playerName(marker)} takes it.`; }
      else {
        next = loose(s, scatter(s, t, p.side, throwDie('Scatter'))); title = 'LOOSE BALL'; detail = 'Contest tied.';
      }
    } else {
      next = loose(s, scatter(s, t, p.side, throwDie('Scatter'))); title = 'INACCURATE PASS'; detail = 'The ball runs loose.';
    }
  } else if (action === 'shoot') {
    const shot = throwDie(`${playerName(p)} shot`, STATS[p.role].finishing + shotQuality(p));
    const save = throwDie(`${playerName(t)} save`, KEEPER_BONUS, t.side);
    if (shot > save) { goal = true; title = 'GOAL'; detail = `${playerName(p)} scores.`; }
    else if (save > shot) { next = give(s, t); title = 'SAVED'; detail = `${playerName(t)} holds it.`; }
    else if (throwDie('Tie: 1-3 save, 4-6 rebound') <= 3) { next = give(s, t); title = 'SAVED'; detail = `${playerName(t)} holds it.`; }
    else { next = loose(s, freeSquare(s, t, p.side === 'blue' ? -1 : 1)); title = 'REBOUND'; detail = 'Loose beside the keeper.'; }
  } else {
    const tackle = throwDie(`${playerName(p)} tackle`, STATS[p.role].defending);
    const keep = throwDie(`${playerName(t)} control`, STATS[t.role].control, t.side);
    if (tackle > keep) { next = give(s, p); title = 'BALL WON'; detail = `${playerName(p)} takes possession.`; }
    else if (keep > tackle) { title = 'TACKLE BEATEN'; detail = `${playerName(t)} keeps the ball.`; }
    else { next = loose(s, scatter(s, t, t.side, throwDie('Scatter'))); title = 'LOOSE BALL'; detail = 'Tackle tied.'; }
  }

  if (goal) {
    const score = { ...s.score, [p.side]: s.score[p.side] + 1 };
    next = { ...kickoff(other(p.side), score), target: s.target };
    if (score[p.side] >= (s.target ?? GOALS_TO_WIN)) next = { ...next, winner: p.side };
  } else {
    next = endTurn({ ...next, atKickoff: false });
  }
  return { state: next, dice, title, detail, goal };
}

export const endTurn = (s: State): State => ({ ...s, active: other(s.active), moved: false });
