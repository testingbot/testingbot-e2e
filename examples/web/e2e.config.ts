import type { E2EConfig } from 'e2e';
import { web } from '@e2e-dev/web';
import { testingbotBrowsers } from '@testingbot/e2e/web';

export default {
  targets: [
    {
      name: 'testingbot-chrome',
      engine: web({ browser: testingbotBrowsers(), viewport: null }),
      app: { url: 'https://example.com' },
    },
    {
      name: 'testingbot-edge',
      engine: web({
        browser: testingbotBrowsers({ browserName: 'edge', capabilities: { platform: 'WIN10', browserVersion: 'latest' } }),
        viewport: null,
      }),
      app: { url: 'https://example.com' },
    },
  ],
  workers: 1,
} satisfies E2EConfig;
