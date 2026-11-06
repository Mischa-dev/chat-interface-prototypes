/** For the shared /tmp/shots/shot.mjs harness; run visuals-e2e.mjs first.
 * node /tmp/shots/shot.mjs http://127.0.0.1:5197 /tmp/shots/visuals-desktop.png --desktop --until load --run /absolute/repo/scripts/visuals-browser.mjs
 * node /tmp/shots/shot.mjs http://127.0.0.1:5197 /tmp/shots/visuals-phone.png --w 390 --h 844 --until load --run /absolute/repo/scripts/visuals-browser.mjs
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
export default async function(page, { shot }) {
  const fixture = JSON.parse(await readFile('/tmp/nook-visuals-e2e.json', 'utf8'));
  const size = page.viewport().width < 600 ? 'phone' : 'desktop';
  const issues = [];
  page.on('pageerror', e => issues.push(e.message));
  await page.waitForFunction(async () => { const { chat } = await import('/src/lib/core/chat.svelte.ts'); return chat.remote?.status === 'live' && chat.threads.length > 0; });
  // the fixture conversation must be in the list (initial boot finished) before selecting it
  await page.waitForFunction(async id => { const { chat } = await import('/src/lib/core/chat.svelte.ts'); return !!chat.thread(id); }, {}, fixture.conversationId);
  await page.evaluate(async id => { const { chat } = await import('/src/lib/core/chat.svelte.ts'); chat.select(id); }, fixture.conversationId);
  await page.waitForFunction(() => document.querySelectorAll('.artifact').length === 6);
  // all four diagram/chart renderers must exist before checking readiness (an empty list is vacuously "ready")
  await page.waitForFunction(() => { const els = [...document.querySelectorAll('.artifact .diagram, .artifact .chart')]; return els.length >= 4 && els.every(el => el.dataset.ready === 'true'); }, { timeout: 60_000 });
  assert.equal(await page.$$eval('.artifact [data-failed="true"]', els => els.length), 0, 'All five kinds rendered');
  assert.match(await page.$eval('.artifact .diagram svg', el => el.textContent), /Question/);
  assert.notEqual(await page.$eval('.artifact .diagram .node rect', el => getComputedStyle(el).stroke), 'none', 'Themed diagram strokes survive sanitization');
  assert.notEqual(await page.$eval('.artifact .diagram .node text', el => getComputedStyle(el).fill), 'rgb(0, 0, 0)', 'Diagram labels are readable');
  for (const part of fixture.artifacts) {
    const selector = `.artifact[data-artifact-id="${part.artifactId}"]`;
    const card = await page.$(selector);
    await card.scrollIntoView();
    await shot(`/tmp/shots/visuals-${part.kind}-${size}-inline.png`);
    await card.$eval('button.expand', el => el.click());
    await page.waitForSelector('dialog[open]');
    await page.waitForFunction(() => [...document.querySelectorAll('dialog[open] .diagram, dialog[open] .chart')].every(el => el.dataset.ready === 'true'));
    const box = await page.$eval('dialog[open]', el => { const r = el.getBoundingClientRect(); return { width: r.width, height: r.height }; });
    if (size === 'phone') { assert.equal(box.width, 390); assert.equal(Math.round(box.height), 844); }
    if (part.kind === 'table') {
      await page.$eval('dialog[open] th button', el => el.click());
      assert.equal(await page.$eval('dialog[open] tbody td', el => el.textContent), 'Chart');
    }
    if (part.kind === 'calc') {
      assert.match(await page.$eval('dialog[open] output', el => el.textContent), /21.65/);
      await page.$eval('dialog[open] input[type="range"]', el => { el.value = '40'; el.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.waitForFunction(() => document.querySelector('dialog[open] output')?.textContent.includes('43.3'));
      await page.waitForFunction(() => document.querySelector('dialog[open] .chart svg')?.textContent.includes('40'));
    }
    await shot(`/tmp/shots/visuals-${part.kind}-${size}-expanded.png`);
    await page.click('dialog[open] button.close');
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    assert.equal(overflow, false, 'No page overflow');
  }
  // Theme updates rerender generated SVG; CSS based tables/controls update automatically.
  const before = await page.$eval('.artifact .diagram svg', el => el.outerHTML);
  await page.evaluate(async () => { const { rice } = await import('/src/lib/core/rice.svelte.ts'); rice.setTheme('gruvbox'); });
  await page.waitForFunction(previous => document.querySelector('.artifact .diagram svg')?.outerHTML !== previous, {}, before);
  // Native modal keyboard behavior closes and restores focus to the expand button.
  const last = fixture.artifacts.at(-1);
  await page.$eval(`.artifact[data-artifact-id="${last.artifactId}"] button.expand`, el => { el.focus(); el.click(); });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('expand')), true);
  assert.deepEqual(issues, []);
  console.log(`PASS ${size}: 5 renderers, table sorting, live calc + chart, theme redraw, modal keyboard/focus, no overflow; screenshots /tmp/shots/visuals-*-${size}-*.png`);
}
