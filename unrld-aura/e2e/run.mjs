// Loads the built extension in Chrome and drives a full task with a scripted model in place of Gemini.
// Needs Chrome for Testing or Chromium: set CHROME_PATH if it is not at the default location.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';

const server = createServer((_req, res) => {
  res.setHeader('content-type', 'text/html');
  res.end(`<title>Shop</title><h1>Tea Shop</h1><p>Assam 5 GBP</p>
    <form method="post" onsubmit="event.preventDefault(); document.title='Sent'">
      <input aria-label="Your name" id="n"><button>Send message</button>
    </form>`);
});
await new Promise((r) => server.listen(0, r));
const site = `http://127.0.0.1:${server.address().port}/`;

const extension = resolve('apps/extension/.output/chrome-mv3');
const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'aura-')), {
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  headless: false,
  args: [
    '--headless=new', '--no-sandbox',
    `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
  ],
});

// The scripted model reads refs out of the prompt exactly as Gemini would.
const prompts = [];
const ref = (prompt, name) => prompt.match(new RegExp(`(e\\d+) \\w+ \\\\?"${name}`))?.[1];
const script = [
  () => ['set_plan', { steps: ['Record the price', 'Fill in the form', 'Send it'] }],
  () => ['record', { rows: [{ product: 'Assam', price: '5 GBP' }] }],
  (p) => ['type', { ref: ref(p, 'Your name'), text: 'Fahaad' }],
  (p) => ['click', { ref: ref(p, 'Send message') }],
  () => ['finish', { success: true, summary: 'Recorded one product and sent the form.' }],
];
await context.route('https://generativelanguage.googleapis.com/**', async (route) => {
  const prompt = JSON.parse(route.request().postData()).contents[0].parts[0].text;
  prompts.push(prompt);
  const [name, args] = script[prompts.length - 1](prompt);
  await route.fulfill({
    json: {
      candidates: [{ content: { role: 'model', parts: [{ functionCall: { name, args } }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
    },
  });
});

try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const id = new URL(worker.url()).host;
  await worker.evaluate(() => chrome.storage.local.set({ settings: { apiKey: 'test-key' } }));

  const page = context.pages()[0];
  await page.goto(site);
  const panel = await context.newPage();
  await panel.setViewportSize({ width: 420, height: 800 });
  await panel.goto(`chrome-extension://${id}/sidepanel.html`);
  await panel.getByLabel('Command').fill('Record the tea price and send my name through the form');
  await page.bringToFront(); // the agent works on the active tab
  await panel.getByLabel('Command').press('Enter');

  await panel.getByRole('button', { name: 'Allow', exact: true }).waitFor({ timeout: 30_000 });
  assert.equal(await page.title(), 'Shop', 'nothing is sent before approval');
  assert.equal(await page.locator('#n').inputValue(), 'Fahaad');
  await panel.screenshot({ path: 'docs/panel-approval.png' });

  await panel.getByRole('button', { name: 'Allow', exact: true }).click();
  await panel.getByRole('status').filter({ hasText: 'completed' }).waitFor({ timeout: 30_000 });
  assert.equal(await page.title(), 'Sent');
  assert.match(await panel.locator('article').innerText(), /1 rows/);
  await panel.screenshot({ path: 'docs/panel-completed.png' });
  console.log(`E2E passed (${prompts.length} model turns)`);
} catch (error) {
  console.error('E2E failed:', error.message, '\nmodel turns:', prompts.length);
  const panel = context.pages().at(-1);
  console.error(await panel.locator('body').innerText().catch(() => ''));
  process.exitCode = 1;
} finally {
  await context.close();
  server.close();
}
