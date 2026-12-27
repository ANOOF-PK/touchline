# TOUCHLINE gameplay spec (v2, dice-driven)

Status: built (v0.2.0).
Items marked (proposed) fill gaps in the brief and can be changed.

## Principles
- Dice decide football actions; attributes and tactics shift the odds.
- No flicking or physics. Animations only replay the resolved result.
- Two players, one device.

## Board and teams (proposed)
- 10 x 7 grid. One player per square.
- Kickoff is a mirrored 1-2-2-1, centred on the middle row, with the forwards either side of the spot.
- Six a side: 1 goalkeeper, 2 defenders, 2 midfielders, 1 forward.
- Match is first to 3 goals.
- Keeper stays within the 2 columns nearest their goal.
- After a goal, positions reset and the conceding side kicks off.

## Attributes (proposed)
| Role | Move | Passing | Finishing | Defending | Ball control |
|---|---|---|---|---|---|
| Goalkeeper (+3 saves) | 1 | 2 | 1 | 1 | 1 |
| Defender | 2 | 2 | 1 | 3 | 2 |
| Midfielder | 3 | 3 | 2 | 2 | 2 |
| Forward | 3 | 2 | 3 | 1 | 3 |

## Turn (proposed)
One optional move, plus one action: Pass, Shoot or Tackle. A turn can also be ended early.
Move distance is counted in squares, no diagonals. Moving onto a loose ball picks it up.

## State machine
KICKOFF -> SELECT_PLAYER -> CHOOSE_ACTION -> CHOOSE_TARGET -> PREVIEW -> ROLLING -> RESULT -> RESOLVE -> END_TURN

- Move: CHOOSE_TARGET returns to CHOOSE_ACTION, no roll.
- PREVIEW: shows modifiers and odds. Cancel returns to CHOOSE_ACTION.
- END_TURN goes to SELECT_PLAYER for the other side.
- RESOLVE goes to KICKOFF on a goal, or FULL_TIME on the third goal.

## Passing
Ball carrier only. D6 + Passing - distance penalty - interception penalty.
- Distance (proposed; squares counted as the longer of across or down): 0 up to 2 squares, -1 for 3-4, -2 for 5 or more.
- Interception (proposed): -1 per opponent beside the pass line, maximum -2.

| Total | Result |
|---|---|
| 6+ | Accurate: receiver gets the ball |
| 4-5 | Contested |
| 3 or less | Inaccurate |

- Contested (proposed): receiver D6 + Ball control vs nearest opponent D6 + Defending. Higher wins, tie leaves the ball loose.
- Inaccurate (proposed): roll D6 to scatter from the target. 1 forward, 2 back, 3 left, 4 right, 5-6 stays. Ball is loose; off-board results stop at the edge.

Accurate is 6+ (decided).

## Shooting
Ball carrier only, within 4 columns of the goal (proposed).
Attacker D6 + Finishing + shot quality, vs keeper D6 + keeper bonus (+3).
- Shot quality (proposed): +2 within 2 columns and central rows, +1 within 2 columns wide, 0 central from 3-4 columns, -1 wide from 3-4 columns.
- Attacker higher: goal.
- Keeper higher: save, keeper holds the ball.
- Tie (proposed): roll D6. 1-3 save, 4-6 rebound to a loose square beside the keeper.
- A scatter or rebound onto an occupied square moves the ball to the nearest empty square.

## Tackling
Adjacent opponent with the ball only (proposed).
Tackler D6 + Defending vs carrier D6 + Ball control.
- Tackler higher: takes possession.
- Carrier higher: keeps it.
- Tie (proposed): ball is loose on an adjacent square.

## Interface (minimum first)
Turn, selected player and attributes, available actions, itemised modifiers, large animated dice showing the real values, named outcome, score and possession.
The table is rendered in 3D with Three.js, using the existing player art and scoreboard.

## Build order
1. Rules module with injectable dice, plus tests for every table above.
2. State machine and grid movement, replacing flick and physics code.
3. Dice and outcome animations.
4. Visual polish.

## Turn and dice interface

- A banner announces each turn. The side to play has a lit corner card and rings under its tokens.
- Each side has its own dice box (NORTH bottom left, SOUTH bottom right; beside the pitch in landscape). Tap the lit die to roll.
- On tall screens in two-player mode, the table turns to face the side to play ("Flip: off" stops it). Landscape never turns.
- Vibration where the browser supports it (not on iPhone).

## Start flow

- Player vs CPU or Player vs Player.
- Team colours (blue, red, purple, orange, pink, black) and first to 1, 3 or 5 goals.
- Three-step how to play, then kick off. Menu reopens it.
