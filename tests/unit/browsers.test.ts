import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testingbotBrowsers } from '../../src/browsers.ts';

const env = { TESTINGBOT_KEY: 'the-key', TESTINGBOT_SECRET: 'the-secret' };

function request(overrides: Partial<Parameters<ReturnType<typeof testingbotBrowsers>['acquire']>[0]> = {}) {
  const lines: string[] = [];
  return {
    lines,
    request: {
      runId: 'run123',
      targetName: 'web',
      slot: 0,
      slots: 1,
      env,
      signal: new AbortController().signal,
      log: (line: string) => lines.push(line),
      ...overrides,
    },
  };
}

function capabilitiesOf(cdpEndpoint: string): Record<string, any> {
  const url = new URL(cdpEndpoint);
  expect(`${url.protocol}//${url.host}${url.pathname}`).toBe('wss://cloud.testingbot.com/puppeteer');
  return JSON.parse(url.searchParams.get('capabilities')!);
}

describe('testingbotBrowsers', () => {
  // Keep the developer's own ~/.testingbot out of the tests.
  beforeEach(() => {
    vi.stubEnv('HOME', '/nonexistent-home');
    return () => vi.unstubAllEnvs();
  });

  it('builds a CDP endpoint with defaults, credentials, and the session name', async () => {
    const { request: req, lines } = request();
    const lease = await testingbotBrowsers().acquire(req);
    expect(lease.id).toBe('web:slot-1');
    expect(capabilitiesOf(lease.cdpEndpoint)).toEqual({
      browserName: 'chrome',
      browserVersion: 'latest',
      platform: 'WIN11',
      'tb:options': { build: 'run123', timeout: 600, maxduration: 7200, name: 'e2e-run123-web-1', key: 'the-key', secret: 'the-secret' },
    });
    expect(lines).toEqual(['TestingBot session "e2e-run123-web-1" in build "run123"']);
    expect(lines.join('\n')).not.toContain('the-secret');
  });

  it('puts browserVersion and platform next to browserName and the rest in tb:options', async () => {
    const provider = testingbotBrowsers({
      browserName: 'edge',
      capabilities: { browserVersion: '140', platform: 'WIN10', build: 'nightly', tunnelIdentifier: 'ci', maxDuration: 1800 },
    });
    const caps = capabilitiesOf((await provider.acquire(request({ slot: 2, slots: 3 }).request)).cdpEndpoint);
    expect(caps.browserName).toBe('edge');
    expect(caps.browserVersion).toBe('140');
    expect(caps.platform).toBe('WIN10');
    expect(caps['tb:options']).toMatchObject({ build: 'nightly', tunnelIdentifier: 'ci', maxDuration: 1800, name: 'e2e-run123-web-3' });
    expect(caps['tb:options']).not.toHaveProperty('maxduration');
  });

  it('keeps a default when the config sets the capability to undefined', async () => {
    const provider = testingbotBrowsers({ capabilities: { platform: undefined, build: undefined } });
    const caps = capabilitiesOf((await provider.acquire(request().request)).cdpEndpoint);
    expect(caps.platform).toBe('WIN11');
    expect(caps['tb:options'].build).toBe('run123');
  });

  it('fails without credentials, naming the variables', async () => {
    await expect(testingbotBrowsers().acquire(request({ env: {} }).request)).rejects.toThrow(/TESTINGBOT_KEY and TESTINGBOT_SECRET are not set/);
  });

  it.each([
    [{ browserName: 'firefox' }, /must be one of chrome, edge/],
    [{ capabilities: { key: 'x' } }, /cannot set `key`/],
    [{ capabilities: { name: 'x' } }, /cannot set `name`/],
    [{ capabilities: { 'tb:options': {} } }, /not nested under `tb:options`/],
    [{ capabilities: { browserName: 'chrome' } }, /set `browserName` as an option/],
    [{ capabilities: { when: new Date() } }, /capabilities\.when/],
    [{ browser: 'chrome' }, /browser/],
  ])('refuses %j', (options, message) => {
    expect(() => testingbotBrowsers(options as never)).toThrow(message);
  });
});
