// After step2-uploads.mjs creates fixtures, use the existing screenshot harness:
// node /tmp/shots/shot.mjs http://127.0.0.1:5199 /tmp/nook-settings.png --until load --run "$PWD/tests/step2-browser.mjs"
export default async (page, helpers) => {
  await page.waitForSelector('textarea');
  await page.evaluate(() => {
    window.__nookUploads = [];
    const open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (...args) {
      if (String(args[1]).startsWith('/api/uploads')) this.addEventListener('load', () => {
        if (this.status === 201) window.__nookUploads.push(JSON.parse(this.responseText));
      });
      return open.apply(this, args);
    };
  });
  const sidebar = async () => {
    await page.evaluate(() => document.querySelector('[aria-label="Threads"], [aria-label="Open sidebar"]').click());
    await page.waitForSelector('nav.side [aria-label="New chat"]');
  };
  await sidebar();
  await page.evaluate(() => document.querySelector('nav.side [aria-label="New chat"]').click());
  await page.focus('textarea');
  await helpers.sleep(350);
  await page.click('[aria-label="Add content"]');
  await page.waitForSelector('input[type=file]:not([accept])');
  const upload = page.waitForResponse((r) => r.url().includes('/api/uploads?') && r.status() === 201);
  await (await page.$('input[type=file]:not([accept])')).uploadFile('/tmp/nook-up-fixtures/notes.md');
  await upload;
  await page.waitForFunction(() => window.__nookUploads.length >= 1);
  const note = await page.evaluate(() => window.__nookUploads[0]);
  await page.waitForFunction(() => [...document.querySelectorAll('.att small')].some((x) => x.textContent.includes('KB')));
  await page.type('textarea', 'Read my uploaded note');
  await page.click('button.send');
  await page.waitForSelector(`a[href="${note.url}"]`);
  const pasteUpload = page.waitForResponse((r) => r.url().includes('/api/uploads?') && r.status() === 201);
  await page.evaluate(() => {
    const dt = new DataTransfer(); dt.items.add(new File(['paste file content'], 'pasted.txt', { type: 'text/plain' }));
    document.querySelector('textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await pasteUpload;
  await page.waitForFunction(() => window.__nookUploads.length >= 2);
  const pasted = await page.evaluate(() => window.__nookUploads[1]);
  await page.waitForFunction(() => [...document.querySelectorAll('.att small')].some((x) => x.textContent.includes('KB')));
  const deleted = page.waitForResponse((r) => r.url().endsWith(pasted.url) && r.request().method() === 'DELETE');
  await page.click('[aria-label="Remove pasted.txt"]');
  if ((await deleted).status() !== 200) throw new Error('Pending upload was not deleted');
  const old = { threads: [{ id: 'ui-browser-import', title: 'Old browser note', pinned: false, updatedAt: Date.now(), messages: [{ id: 'ui-old-message', author: 'me', text: 'Import from this browser', at: Date.now(), state: 'done' }] }] };
  await page.evaluate((data) => localStorage.setItem('nook.data.v1', JSON.stringify(data)), old);
  await sidebar();
  await page.evaluate(() => document.querySelector('nav.side [aria-label="Customize"]').click());
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Chat'));
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Chat').click());
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.includes('Import old browser chats')));
  let previewed = false;
  page.once('dialog', async (dialog) => { previewed = dialog.message().includes('1 chats, 1 messages'); await dialog.accept(); });
  const imported = page.waitForResponse((r) => r.url().endsWith('/api/import') && r.request().method() === 'POST');
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Import old browser chats')).click());
  if ((await imported).status() !== 200 || !previewed) throw new Error('Missing counted import confirmation');
  await page.select('select[aria-label="Provider"]', 'openai-compatible');
  await page.$eval('select[aria-label="Provider"]', (el) => el.scrollIntoView({ block: 'start' }));
  await helpers.sleep(400);
  console.log('UI PASS: file picker → progress → send, paste upload → delete, counted import confirmation, compatible form.');
};
