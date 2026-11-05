/** Security regression through /tmp/shots/shot.mjs --until load --run THIS_FILE. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
export default async function(page, { shot }) {
  const f = JSON.parse(await readFile('/tmp/nook-visuals-e2e.json', 'utf8'));
  const cspErrors = [], external = [];
  const origin = new URL(page.url()).origin;
  page.on('console', m => { if (/unsafe-eval|Content Security Policy/.test(m.text())) cspErrors.push(m.text()); });
  await page.evaluate(() => {
    const meta = document.createElement('meta');
    meta.httpEquiv = 'Content-Security-Policy';
    meta.content = "script-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'";
    document.head.append(meta);
  });
  await page.setRequestInterception(true);
  page.on('request', async request => {
    const u = new URL(request.url());
    if (u.protocol.startsWith('http') && u.origin !== origin) external.push(request.url());
    if (u.pathname === `/api/artifacts/${f.artifacts.find(p => p.kind === 'svg').artifactId}`) {
      const data = await (await fetch(request.url())).json();
      // Deliberately bypass the server sanitizer; the client must independently strip all of this.
      data.spec.source = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50" onload="window.__svgAttack=1"><script>window.__svgAttack=1</script><foreignObject><img xmlns="http://www.w3.org/1999/xhtml" src="https://invalid.example/attack" onerror="window.__svgAttack=1"/></foreignObject><image href="https://invalid.example/attack"/><style>@import "https://invalid.example/attack";</style><rect width="20" height="20" fill="url(&#104;ttps://invalid.example/attack)"/><text x="1" y="30">Safe text</text></svg>';
      await request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    } else if (u.pathname === `/api/artifacts/${f.artifacts[0].artifactId}` && u.search === '?version=1') {
      const data = await (await fetch(request.url())).json();
      data.spec.source = 'This is not a mermaid diagram';
      await request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    } else await request.continue();
  });
  await page.waitForFunction(async () => { const { chat } = await import('/src/lib/core/chat.svelte.ts'); return !!chat.remote && chat.threads.length > 0; });
  await page.evaluate(async id => { const { chat } = await import('/src/lib/core/chat.svelte.ts'); chat.select(id); }, f.conversationId);
  await page.waitForFunction(() => document.querySelectorAll('.artifact').length === 6 && document.querySelector('.artifact [data-failed="true"]'));
  await page.waitForFunction(() => [...document.querySelectorAll('.artifact .chart')].length === 2 && [...document.querySelectorAll('.artifact .chart')].every(el => el.dataset.ready === 'true'));
  assert.deepEqual(cspErrors, [], 'Charts work without unsafe-eval');
  assert.deepEqual(external, [], 'No external requests from visual rendering');
  const svg = await page.$eval('.artifact [data-kind="svg"] .svg', el => el.innerHTML);
  assert.doesNotMatch(svg, /script|foreignObject|image|style|onload|onerror|href|https|url\(/);
  assert.equal(await page.evaluate(() => window.__svgAttack), undefined);
  assert.equal(await page.$eval('.artifact [data-failed="true"] .alt', el => el.textContent), 'A question becomes a tool call. The tool returns structured data, which nook displays as a native visual.');
  await page.$eval('.artifact [data-failed="true"]', el => el.scrollIntoView({ block: 'center' }));
  await shot('/tmp/shots/visuals-fallback-desktop.png');
  console.log('PASS browser security: independent SVG sanitizer, no external requests, chart rendering without unsafe-eval, Mermaid failure text equivalent');
}
