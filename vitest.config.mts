import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';

const serverOnly = new URL('./tests/stubs/server-only.ts', import.meta.url).pathname;

/**
 * The Chromium this container already ships.
 *
 * The Playwright package wants a build it does not have and downloading one is
 * blocked, so the browser has to be found rather than fetched. The directory
 * carries a build number that changes whenever the image is rebuilt, and the
 * layout under it has changed too (`chrome-linux` became `chrome-linux64`), so
 * a hard-coded path silently stops the browser tests from running at all —
 * which is exactly what it did. Look for it instead.
 */
function findChromium(): string | undefined {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;

  const root = '/opt/pw-browsers';
  if (!existsSync(root)) return undefined;

  const candidates = readdirSync(root)
    .filter((entry) => entry.startsWith('chromium-'))
    .sort()
    .reverse();

  for (const candidate of candidates) {
    for (const layout of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
      const path = join(root, candidate, layout);
      if (existsSync(path)) return path;
    }
  }
  return undefined;
}

const chromium = findChromium();

export default defineConfig({
  resolve: {
    // Resolves the `@/*` alias from tsconfig.json.
    tsconfigPaths: true,
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['tests/**/*.test.ts'],
          // `server-only` throws when imported outside a server component; under
          // Vitest every module is plain Node, so it is stubbed out.
          alias: { 'server-only': serverOnly },
        },
      },
      {
        // The queue is React, refs, storage and focus. None of that is provable
        // in Node: every bug it has shipped lived in how those fit together, not
        // in the logic each piece runs. These tests drive the real hook in a
        // real browser.
        extends: true,
        test: {
          name: 'browser',
          include: ['tests/browser/**/*.test.tsx'],
          setupFiles: ['./tests/browser/setup.ts'],
          alias: { 'server-only': serverOnly },
          browser: {
            enabled: true,
            provider: playwright({ launchOptions: { executablePath: chromium } }),
            headless: true,
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
  },
});
