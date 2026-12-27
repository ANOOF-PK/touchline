// Start flow: who to play, colours and match length, then how to play.
import { COLOURS, loadSettings, saveSettings } from './settings';
import type { Colour, Settings } from './settings';
import type { Side } from './rules';

export function setupMenu(onStart: (s: Settings) => void, onResume: () => void) {
  const root = document.getElementById('menu')!;
  const settings = loadSettings();
  let step = 0, resumable = false;

  const make = (tag: string, cls = '', text = '') => {
    const e = document.createElement(tag);
    e.className = cls;
    e.textContent = text;
    return e;
  };
  const btn = (cls: string, text: string, onClick: () => void) => {
    const b = make('button', cls, text) as HTMLButtonElement;
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  };
  const go = (n: number) => { step = n; draw(); };

  const swatches = (side: Side, title: string) => {
    const row = make('div', 'swatches');
    row.append(make('span', 'label', title));
    const other: Side = side === 'blue' ? 'red' : 'blue';
    for (const key of Object.keys(COLOURS) as Colour[]) {
      const b = btn('swatch' + (settings.colours[side] === key ? ' on' : ''), '', () => {
        // Picking the other side's colour swaps the two.
        if (settings.colours[other] === key) settings.colours[other] = settings.colours[side];
        settings.colours[side] = key;
        draw();
      });
      b.style.background = `linear-gradient(${COLOURS[key].light}, ${COLOURS[key].dark})`;
      b.id = `colour-${side}-${key}`;
      b.setAttribute('aria-label', `${title}: ${COLOURS[key].name}`);
      b.setAttribute('aria-pressed', String(settings.colours[side] === key));
      row.append(b);
    }
    return row;
  };

  function draw() {
    const card = make('div', 'sheet');
    const logo = make('img', 'logo') as HTMLImageElement;
    logo.src = `${import.meta.env.BASE_URL}assets/wordmark.png`;
    logo.alt = 'TOUCHLINE';
    card.append(logo);
    const cpu = settings.mode === 'cpu';
    if (step === 0) {
      card.append(make('p', 'lead', 'Dice football on a tabletop.'));
      const pick = (mode: Settings['mode'], title: string, note: string) => {
        const b = btn('mode', '', () => { settings.mode = mode; go(1); });
        b.id = `mode-${mode}`;
        b.append(make('b', '', title), make('small', '', note));
        return b;
      };
      card.append(pick('cpu', 'Player vs CPU', 'Play the computer'), pick('pvp', 'Player vs Player', 'Two players, one device'));
      if (resumable) card.append(btn('link', 'Back to match', close));
    } else if (step === 1) {
      card.append(swatches('blue', cpu ? 'Your colour' : 'North'), swatches('red', cpu ? 'CPU colour' : 'South'));
      const goals = make('div', 'swatches');
      goals.append(make('span', 'label', 'Goals to win'));
      for (const n of [1, 3, 5]) goals.append(btn('pill' + (settings.goals === n ? ' on' : ''), String(n), () => { settings.goals = n; draw(); }));
      card.append(goals);
      const next = btn('primary', 'Next', () => go(2));
      next.id = 'menu-next';
      card.append(next, btn('link', 'Back', () => go(0)));
    } else {
      const list = make('ol', 'how');
      for (const [title, note] of [
        ['Pick a player', 'Tap one of yours. You may move one player each turn.'],
        ['Choose an action', 'Pass, shoot or tackle. You see the odds first.'],
        ['Roll the dice', 'Tap your glowing die. The dice decide what happens.']
      ]) {
        const li = make('li');
        li.append(make('b', '', title), make('small', '', note));
        list.append(li);
      }
      const start = btn('primary', 'Kick off', () => {
        saveSettings(settings);
        resumable = true;
        close(false);
        onStart(structuredClone(settings));
      });
      start.id = 'menu-start';
      card.append(list, start, btn('link', 'Back', () => go(1)));
    }
    root.replaceChildren(card);
  }

  function close(resume: boolean | Event = true) {
    root.hidden = true;
    if (resume !== false) onResume();
  }
  function open() {
    root.hidden = false;
    go(0);
  }
  return { open };
}
