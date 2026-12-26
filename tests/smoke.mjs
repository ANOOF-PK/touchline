// Plays a few turns in a real browser against the built game and saves screenshots.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

mkdirSync('shots', { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
try {
  for (const [name, width, height] of [['landscape', 844, 340], ['portrait', 390, 664], ['desktop', 1280, 720]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
    await page.goto('http://localhost:4173/touchline/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(2000);
    const shot = label => page.screenshot({ path: `shots/${name}-${label}.png` });
    const tap = async (x, y) => {
      const at = await page.evaluate(q => window.touchline.table.screenPoint(q), { x, y });
      await page.mouse.click(at.x, at.y);
    };
    const phase = p => page.waitForFunction(want => window.touchline.phase === want, p, { timeout: 60000 });
    await shot('1-kickoff');
    await tap(4, 3); await page.click('#move'); await shot('2-move'); await page.click('#cancel');
    await page.click('#pass'); await tap(3, 4); await shot('3-preview');
    await page.click('#roll'); await page.waitForTimeout(500); await shot('4-dice');
    await phase('RESULT'); await shot('5-result');
    await page.click('#continue'); await phase('SELECT_PLAYER');
    await page.evaluate(() => {
      const g = window.touchline;
      g.restart();
      Object.assign(g.state.players[5], { x: 8, y: 3 });
      g.state.ball = { x: 8, y: 3, carrier: 5 };
      g.table.snap(g.state);
    });
    await tap(8, 3); await page.click('#shoot'); await page.click('#roll');
    await phase('RESULT'); await shot('6-shot');
    await page.click('#continue'); await page.waitForTimeout(450); await shot('7-ball');
    await phase('SELECT_PLAYER'); await shot('8-after');
    await page.close();
  }
} catch (e) {
  errors.push(e.message.split('\n')[0]);
}
await browser.close();
for (const e of errors) console.log(`::error::${e}`);
process.exit(errors.length ? 1 : 0);
