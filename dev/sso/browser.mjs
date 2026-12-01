// The Keycloak sign-in and sign-out in a real browser (headless Chromium),
// the page's own code running: what try.mjs, speaking HTTP, cannot see.
//
//   npm install --prefix dev/sso/run/browser playwright-core
//   node dev/sso/browser.mjs
//
// Chromium: CHROMIUM, else Playwright's cached one (npx playwright install chromium).

import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const { chromium } = createRequire(path.join(here, 'run/browser/package.json'))('playwright-core');

function cachedChromium() {
  const cache = path.join(homedir(), '.cache/ms-playwright');
  const dir = readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().at(-1);
  return dir && path.join(cache, dir, 'chrome-linux64/chrome');
}

let failed = 0;
function check(name, ok, detail = '') {
  if (!ok) {
    failed++;
  }
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? cachedChromium() });
const page = await (await browser.newContext()).newPage();

// Signs in with Keycloak from the dashboard at base; whether it asked the password
async function signInWithKeycloak(base, username, password) {
  await page.goto(base);
  await page.getByText('Continue with Keycloak (dev)').click();
  await page.waitForURL(/localhost:8180|localhost:8080\/$/);
  let asked = false;
  if (page.url().includes('localhost:8180')) {
    asked = true;
    await page.fill('#username', username);
    await page.fill('#password', password);
    await page.click('#kc-login');
  }
  await page.waitForURL('http://localhost:8080/');
  await page.locator('.account-button').waitFor({ timeout: 10_000 });
  return asked;
}

try {
  // Opened at another address than Keycloak comes back to
  const asked = await signInWithKeycloak('http://127.0.0.1:8080/', 'kate', 'kate-password-1');
  check('opened at 127.0.0.1: kate signs in at the first try', asked);

  // Signing out from the account menu, as a person does. Keycloak's logout
  // made slow, as over a network: the page must not load itself again
  // meanwhile (the server closes its connection as it signs out), which
  // would cancel the way to Keycloak
  await page.route('**/protocol/openid-connect/logout*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await page.click('.account-button');
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.waitForURL('http://localhost:8080/', { timeout: 10_000 });
  await page.getByText('Continue with Keycloak (dev)').waitFor({ timeout: 10_000 });
  check('signing out ends at the sign-in page', true);

  const askedAgain = await signInWithKeycloak('http://localhost:8080/', 'kate', 'kate-password-1');
  check('after signing out, Keycloak asks the password again', askedAgain);
} catch (e) {
  check('the browser run', false, String(e).split('\n')[0]);
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
