import test from 'node:test';
import assert from 'node:assert/strict';
import { endTurn, kickoff, move, resolve, rollDie } from '../src/rules.ts';
import { plan } from '../src/cpu.ts';

test('cpu plays legal turns and matches finish', () => {
  let goals = 0;
  for (let game = 0; game < 3; game++) {
    let s = { ...kickoff('blue'), target: 1 } as ReturnType<typeof kickoff>;
    for (let turn = 0; turn < 300 && !s.winner; turn++) {
      const p = plan(s, 8);
      if (p.move) s = move(s, p.move.id, p.move.to);
      s = p.act ? resolve(s, p.act.id, p.act.action, p.act.target, rollDie).state : endTurn(s);
    }
    if (s.winner) goals++;
  }
  assert.ok(goals >= 2, `only ${goals} of 3 matches produced a goal`);
});
