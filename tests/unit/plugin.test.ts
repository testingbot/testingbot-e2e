import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error The plugin is plain JavaScript without declarations.
import testingbotPlugin, { createWebDriver, testingbotCapabilities } from '../../agent-device-plugin/agent-device.js';

const host = {
  env: { TESTINGBOT_KEY: 'k', TESTINGBOT_SECRET: 's' },
  options: {},
  clientVersion: 'test',
  createError: (code: string, message: string, details?: unknown) => Object.assign(new Error(message), { code, details }),
};

describe('agent-device plugin', () => {
  it('tracks the version of the agent-device @e2e-dev/mobile runs', () => {
    // @e2e-dev/mobile pins the exact agent-device it starts lease daemons with.
    const mobile = JSON.parse(readFileSync(new URL('../../node_modules/@e2e-dev/mobile/package.json', import.meta.url), 'utf8'));
    const plugin = JSON.parse(readFileSync(new URL('../../agent-device-plugin/package.json', import.meta.url), 'utf8'));
    expect(plugin.version).toBe(mobile.dependencies['agent-device']);
  });

  it('declares a v2 provider with its credential variables', async () => {
    const plugin = testingbotPlugin();
    expect(plugin).toMatchObject({ apiVersion: 2, provider: 'testingbot', credentials: { variables: ['TESTINGBOT_KEY', 'TESTINGBOT_SECRET'] } });
    expect((await plugin.setup(host)).webDriver.endpoint).toBe('https://hub.testingbot.com/wd/hub/');
    expect(testingbotPlugin({ credentials: { key: 'a', secret: 'b' } }).credentials.variables).toEqual([]);
  });

  it('builds W3C capabilities for a real iOS device', () => {
    expect(
      testingbotCapabilities({
        platform: 'ios',
        deviceName: 'iPhone 16',
        osVersion: '18',
        app: 'tb://abc',
        deviceType: 'real',
        build: 'run1',
        name: 'e2e-run1-ios-1',
        flags: { providerDeviceOrientation: 'landscape', providerTimezone: 'Europe/Brussels', providerGeoLocation: 'DE', providerAppiumVersion: 'latest', providerLocale: 'fr_CA' },
      }),
    ).toEqual({
      platformName: 'iOS',
      'appium:automationName': 'XCUITest',
      'appium:deviceName': 'iPhone 16',
      'appium:platformVersion': '18',
      'appium:app': 'tb://abc',
      'appium:orientation': 'LANDSCAPE',
      'appium:locale': 'fr_CA',
      'tb:options': {
        name: 'e2e-run1-ios-1',
        build: 'run1',
        idletimeout: 900,
        maxduration: 7200,
        realDevice: true,
        appiumVersion: 'latest',
        timeZone: 'Europe/Brussels',
        'testingbot.geoCountryCode': 'DE',
      },
    });
  });

  it('prepares an Android emulator session from the lease flags', async () => {
    const webDriver = createWebDriver(host);
    const session = await webDriver.prepareSession({
      req: { flags: { platform: 'android', device: 'Pixel 8', providerOsVersion: '14', providerApp: 'tb://app1', providerSessionName: 's1' } },
      lease: { leaseId: 'lease1', runId: 'run1' },
      base: { provider: 'testingbot', endpoint: webDriver.endpoint, platform: 'android', deviceName: 'x', webdriverCapabilities: {} },
    });
    expect(session.platform).toBe('android');
    expect(session.auth).toEqual({ username: 'k', accessKey: 's' });
    expect(session.webdriverCapabilities).toMatchObject({
      platformName: 'Android',
      'appium:automationName': 'UiAutomator2',
      'appium:app': 'tb://app1',
      'tb:options': { name: 's1', build: 'run1' },
    });
    expect(session.webdriverCapabilities['tb:options']).not.toHaveProperty('realDevice');
  });

  it('refuses a lease without credentials or a device', async () => {
    const webDriver = createWebDriver({ ...host, env: {} });
    const args = {
      req: { flags: { platform: 'android', device: 'Pixel 8', providerOsVersion: '14', providerApp: 'tb://app1' } },
      lease: { leaseId: 'l', runId: 'r' },
      base: {},
    };
    await expect(webDriver.prepareSession(args)).rejects.toThrow(/TESTINGBOT_KEY and TESTINGBOT_SECRET/);
    await expect(createWebDriver(host).prepareSession({ ...args, req: { flags: { platform: 'ios' } } })).rejects.toThrow(/--device/);
  });
});
