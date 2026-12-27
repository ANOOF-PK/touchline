# TOUCHLINE

Tabletop football where the dice decide and your plan matters more than your thumb.

**Play:** https://anoof-pk.github.io/touchline/ (phone or desktop, nothing to install)

## 5W1H

**Who is it for?**
Two people sharing one phone, or one person who wants a quick match against the CPU.

**What is it?**
A turn-based football board game. Six a side. Pick a player, choose a move, roll, live with it.

**When do you play it?**
When you have a few minutes and someone to beat. First to 1, 3 or 5 goals.

**Where does it run?**
In the browser. Landscape or portrait.

**Why build it?**
The first version was flick physics, and it felt like every other flick game. The skill was in the finger. I wanted the skill in the decision: who moves, who to pass to, when the shot is worth it.

**How is it built?**
TypeScript, Three.js and Vite, deployed to GitHub Pages. The rules live apart from the graphics, so what you see is what the dice actually did.

## How the game works

### Your turn
1. Tap one of your players. You may move one player per turn.
2. Choose **Pass**, **Shoot** or **Tackle**. Check the odds.
3. Tap your glowing die.
4. The result plays out and the turn passes.

You can also move and end the turn.

### Players

| Role | Count | Move | Passing | Finishing | Defending | Ball control |
|---|---|---|---|---|---|---|
| Goalkeeper | 1 | 1 | 2 | 1 | 1 | 1 |
| Defender | 2 | 2 | 2 | 1 | 3 | 2 |
| Midfielder | 2 | 3 | 3 | 2 | 2 | 2 |
| Forward | 1 | 3 | 2 | 3 | 1 | 3 |

The keeper stays in the two columns in front of goal. Walk onto a loose ball to claim it.

### Pass
D6 + passing - distance - interception

| Total | Result |
|---|---|
| 6 or more | Accurate |
| 4 or 5 | Contested: receiver and nearest opponent roll for it |
| 3 or less | The ball runs loose |

Distance costs 0 up to 2 squares, 1 up to 4, then 2. Each opponent in the passing lane costs 1, up to 2.

### Shoot
Allowed from the four columns nearest the goal.

Attacker: D6 + finishing + shot quality (-1 to +2, better when close and central).
Keeper: D6 + 3.

Higher total wins. On a tie, one more die: 1-3 save, 4-6 rebound.

### Tackle
Only from an adjacent square. D6 + defending against D6 + ball control. Win it, get beaten, or tie and the ball runs loose.

## Design calls

| Problem | Call |
|---|---|
| "Whose turn is it?" | Turn banner, a lit corner card and rings under that side's players |
| The far player sees the pitch backwards | On tall screens in two-player mode the table turns. It can be switched off |
| Turning a wide screen was disorienting | Landscape never turns |
| Dice felt like a footnote | Each side gets its own dice box, and 3D dice land on the pitch |

## Known limits

- No vibration on iPhone. Browsers there don't offer it.
- One CPU difficulty.
- No online play, throw-ins, corners or fouls.
- Automated browser checks have run. Testing with real players on real phones is next.

## Run it locally

Needs Node 22 or later.

```
npm install
npm run dev
npm test
```

Full rules: [docs/GAMEPLAY.md](docs/GAMEPLAY.md)
