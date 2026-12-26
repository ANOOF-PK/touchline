import test from 'node:test';
import assert from 'node:assert/strict';
import { kickoff, move, moveTargets, passPenalties, preview, resolve, shotQuality, targets, carrier, playerAt, rollDie, COLS, ROWS } from '../src/rules.ts';
import type { State, Action } from '../src/rules.ts';

const dice = (...v: number[]) => () => { assert.ok(v.length, 'too many rolls'); return v.shift()!; };
const place = (s: State, id: number, x: number, y: number): State => {
  const players = s.players.map(p => (p.id === id ? { ...p, x, y } : p));
  return { ...s, players, ball: s.ball.carrier === id ? { x, y, carrier: id } : s.ball };
};
const hold = (s: State, id: number): State => ({ ...s, ball: { x: s.players[id].x, y: s.players[id].y, carrier: id } });

test('kickoff: six a side, forward holds the ball', () => {
  const s = kickoff('blue');
  assert.equal(s.players.length, 12);
  assert.equal(carrier(s)!.role, 'FW');
  assert.equal(new Set(s.players.map(p => `${p.x},${p.y}`)).size, 12);
});
test('movement: range, occupancy, keeper zone, one per turn', () => {
  const s = kickoff('blue');
  assert.ok(moveTargets(s, s.players[0]).every(q => q.x <= 1));
  assert.ok(moveTargets(s, s.players[5]).every(q => !playerAt(s, q) && Math.abs(q.x - 4) + Math.abs(q.y - 3) <= 3));
  const moved = move(s, 5, { x: 4, y: 4 });
  assert.deepEqual(moved.ball, { x: 4, y: 4, carrier: 5 });
  assert.equal(moveTargets(moved, moved.players[1]).length, 0);
});
test('moving onto a loose ball picks it up', () => {
  const s: State = { ...kickoff('blue'), ball: { x: 4, y: 2, carrier: null } };
  assert.equal(move(s, 3, { x: 4, y: 2 }).ball.carrier, 3);
});
test('pass thresholds: 6+ accurate, 4-5 contested, 3- inaccurate', () => {
  const s = place(hold(kickoff('blue'), 3), 4, 3, 4); // MF to MF, 2 squares
  assert.deepEqual(passPenalties(s, s.players[3], s.players[4]), { distance: 0, interception: 0 });
  assert.equal(resolve(s, 3, 'pass', 4, dice(3)).title, 'ACCURATE PASS');
  assert.equal(resolve(s, 3, 'pass', 4, dice(2, 6, 1)).title, 'PASS HELD');
  assert.equal(resolve(s, 3, 'pass', 4, dice(1, 1, 6)).title, 'INTERCEPTED');
  const far = place(hold(kickoff('blue'), 1), 2, 2, 2); // DF, +2
  const miss = resolve(far, 1, 'pass', 2, dice(1, 1));
  assert.equal(miss.title, 'INACCURATE PASS');
  assert.equal(miss.state.ball.carrier, null);
  assert.equal(miss.state.active, 'red');
});
test('distance and interception penalties', () => {
  let s = hold(kickoff('blue'), 1);
  s = place(place(s, 1, 0, 0), 4, 6, 0);
  s = place(place(place(s, 6, 1, 0), 7, 2, 0), 8, 3, 0);
  assert.deepEqual(passPenalties(s, s.players[1], s.players[4]), { distance: 2, interception: 2 });
});
test('shooting: range, quality, goal, save, rebound', () => {
  let s = kickoff('blue');
  assert.equal(targets(s, s.players[5], 'shoot').length, 0);
  s = place(s, 5, 8, 3);
  assert.equal(shotQuality(s.players[5]), 2);
  const goal = resolve(s, 5, 'shoot', 6, dice(3, 1));
  assert.equal(goal.title, 'GOAL');
  assert.deepEqual(goal.state.score, { blue: 1, red: 0 });
  assert.equal(goal.state.active, 'red');
  assert.equal(resolve(s, 5, 'shoot', 6, dice(1, 6)).state.ball.carrier, 6);
  assert.equal(resolve(s, 5, 'shoot', 6, dice(1, 3, 2)).title, 'SAVED'); // 6 v 6
  const rebound = resolve(s, 5, 'shoot', 6, dice(1, 3, 5));
  assert.equal(rebound.title, 'REBOUND');
  assert.equal(playerAt(rebound.state, rebound.state.ball), undefined);
});
test('third goal wins the match', () => {
  const s = place({ ...kickoff('blue'), score: { blue: 2, red: 0 } }, 5, 8, 3);
  const r = resolve(s, 5, 'shoot', 6, dice(6, 1));
  assert.equal(r.state.winner, 'blue');
  assert.equal(moveTargets(r.state, r.state.players[6]).length, 0);
});
test('tackling: adjacent only; win, beaten, tie', () => {
  let s = kickoff('blue');
  assert.equal(targets({ ...s, active: 'red' }, s.players[7], 'tackle').length, 0);
  s = { ...place(s, 7, 5, 3), active: 'red' as const }; // red DF beside blue FW
  assert.equal(resolve(s, 7, 'tackle', 5, dice(4, 2)).state.ball.carrier, 7);
  assert.equal(resolve(s, 7, 'tackle', 5, dice(1, 6)).state.ball.carrier, 5);
  assert.equal(resolve(s, 7, 'tackle', 5, dice(3, 3, 1)).state.ball.carrier, null);
});
test('preview odds match the thresholds', () => {
  const s = place(hold(kickoff('blue'), 3), 4, 3, 4);
  assert.match(preview(s, s.players[3], 'pass', s.players[4]).odds, /Accurate 67% · Contested 33% · Miss 0%/);
});
test('random matches never reach an illegal state', () => {
  const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
  let finished = 0;
  for (let m = 0; m < 200; m++) {
    let s = kickoff('blue');
    for (let turn = 0; turn < 600 && !s.winner; turn++) {
      const mine = s.players.filter(p => p.side === s.active);
      const holder = carrier(s);
      const mover = holder?.side === s.active ? holder : pick(mine);
      const goalX = s.active === 'blue' ? COLS - 1 : 0;
      const want = holder?.side === s.active ? { x: goalX, y: 2 } : s.ball;
      const best = moveTargets(s, mover).sort((a, b) => Math.abs(a.x - want.x) + Math.abs(a.y - want.y) - Math.abs(b.x - want.x) - Math.abs(b.y - want.y))[0];
      if (best) s = move(s, mover.id, best);
      const options = (['shoot', 'tackle', 'pass'] as Action[]).flatMap(a =>
        s.players.flatMap(p => targets(s, p, a).map(t => [p.id, a, t.id] as const)));
      const shot = options.find(o => o[1] === 'shoot');
      const choice = shot ?? (options.length ? pick(options) : null);
      s = choice ? resolve(s, ...choice, rollDie).state : { ...s, active: s.active === 'blue' ? 'red' : 'blue', moved: false };
      assert.equal(new Set(s.players.map(p => `${p.x},${p.y}`)).size, 12);
      assert.ok(s.ball.x >= 0 && s.ball.x < COLS && s.ball.y >= 0 && s.ball.y < ROWS);
      const c = carrier(s);
      if (c) assert.deepEqual([c.x, c.y], [s.ball.x, s.ball.y]);
      else assert.equal(playerAt(s, s.ball), undefined);
    }
    if (s.winner) finished++;
  }
  assert.ok(finished > 0);
});
test('ball is on the centre spot at kickoff and after a goal, until played', () => {
  const s = kickoff('blue');
  assert.equal(s.atKickoff, true);
  assert.equal(move(s, 1, { x: 2, y: 0 }).atKickoff, true);
  assert.equal(move(s, 5, { x: 4, y: 4 }).atKickoff, false);
  assert.equal(resolve(s, 5, 'pass', 4, dice(6)).state.atKickoff, false);
  assert.equal(resolve(place(s, 5, 8, 3), 5, 'shoot', 6, dice(6, 1)).state.atKickoff, true);
});
test('kickoff formation is symmetrical', () => {
  const at = new Set(kickoff('blue').players.map(p => `${p.side},${p.x},${p.y}`));
  for (const p of kickoff('blue').players) {
    assert.ok(at.has(`${p.side},${p.x},${ROWS - 1 - p.y}`), 'top and bottom match');
    assert.ok(at.has(`${p.side === 'blue' ? 'red' : 'blue'},${COLS - 1 - p.x},${p.y}`), 'sides match');
  }
});
