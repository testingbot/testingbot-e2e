import { beforeEach, describe, expect, it, vi } from 'vitest';

const leaseAcquire = vi.fn(async (_request: unknown, _lease: unknown) => ({ id: 'lease-1' }));
vi.mock('@e2e-dev/mobile/lease', () => ({
  agentDeviceLeases: () => ({ acquire: leaseAcquire, release: vi.fn() }),
  agentDevicePlugin: () => ({ assertVersion: vi.fn(), prepareHome: vi.fn() }),
}));
const uploadApp = vi.fn(async () => 'tb://uploaded');
vi.mock('../../src/api.ts', async (original) => ({ ...(await original<typeof import('../../src/api.ts')>()), uploadApp }));

const { testingbot } = await import('../../src/provider.ts');

function request(overrides: Record<string, unknown> = {}) {
  return {
    platform: 'android' as const,
    runId: 'run1',
    targetName: 'android',
    slot: 0,
    slots: 1,
    agentDeviceVersion: '0.0.0',
    projectRoot: '/project',
    env: { TESTINGBOT_KEY: 'k', TESTINGBOT_SECRET: 's' },
    signal: new AbortController().signal,
    log: vi.fn(),
    ...overrides,
  };
}

describe('testingbot', () => {
  beforeEach(() => {
    leaseAcquire.mockClear();
    uploadApp.mockClear();
  });

  it('leases with the selectors and credentials the plugin reads', async () => {
    const provider = testingbot({ device: 'Pixel 8', osVersion: '14', app: 'tb://app', timezone: 'Etc/UTC', orientation: 'portrait' });
    await provider.acquire(request());
    const [, lease] = leaseAcquire.mock.calls[0]! as [unknown, any];
    expect(lease.env).toEqual({ TESTINGBOT_KEY: 'k', TESTINGBOT_SECRET: 's' });
    expect(lease.selectors).toEqual({
      device: 'Pixel 8',
      providerOsVersion: '14',
      providerApp: 'tb://app',
      providerDeviceType: 'virtual',
      providerBuild: 'run1',
      providerSessionName: 'e2e-run1-android-1',
      providerTimezone: 'Etc/UTC',
      providerDeviceOrientation: 'portrait',
    });
    expect(uploadApp).not.toHaveBeenCalled();
  });

  it('uploads a local app once per run, for every slot', async () => {
    const provider = testingbot({ device: 'Pixel 8', osVersion: '14', app: 'builds/app.apk', sessionName: 'nightly' });
    await Promise.all([provider.acquire(request({ slots: 2 })), provider.acquire(request({ slot: 1, slots: 2 }))]);
    expect(uploadApp).toHaveBeenCalledTimes(1);
    expect(uploadApp.mock.calls[0]).toContain('/project/builds/app.apk');
    const names = leaseAcquire.mock.calls.map(([, lease]) => (lease as any).selectors.providerSessionName);
    expect(names).toEqual(['nightly-1', 'nightly-2']);
    expect(leaseAcquire.mock.calls.every(([, lease]) => (lease as any).selectors.providerApp === 'tb://uploaded')).toBe(true);
  });

  it('shares one upload between targets that install the same file', async () => {
    const options = { device: 'Pixel 8', osVersion: '14', app: 'builds/shared.apk' };
    await testingbot(options).acquire(request({ runId: 'run-shared', targetName: 'emulator' }));
    await testingbot({ ...options, deviceType: 'real' }).acquire(request({ runId: 'run-shared', targetName: 'real' }));
    expect(uploadApp).toHaveBeenCalledTimes(1);
  });

  it('explains a session TestingBot queued past the lease window', async () => {
    leaseAcquire.mockRejectedValueOnce(new Error('testingbot did not create the WebDriver session within 299999ms.'));
    await expect(testingbot({ device: 'd', osVersion: '1', app: 'tb://a' }).acquire(request())).rejects.toThrow(/parallel limit/);
  });

  it('refuses a target appPath', async () => {
    await expect(testingbot({ device: 'd', osVersion: '1', app: 'tb://a' }).acquire(request({ appPath: '/x.apk' }))).rejects.toThrow(/leave the target's `app.appPath` out/);
  });

  it.each([
    [{ osVersion: '14', app: 'tb://a' }, /`device` is required/],
    [{ device: 'd', osVersion: '14', app: 'http://insecure/app.apk' }, /not a plain http URL/],
    [{ device: 'd', osVersion: '14', app: 'tb://a', deviceType: 'cloud' }, /`deviceType`/],
    [{ device: 'd', osVersion: '14', app: 'tb://a', orientation: 'up' }, /`orientation`/],
    [{ device: 'd', osVersion: '14', app: 'tb://a', project: 'p' }, /project/],
    [{ device: 'd', osVersion: '14', app: 'tb://a', build: '' }, /`build` must be a non-empty string/],
  ])('refuses %j', (options, message) => {
    expect(() => testingbot(options as never)).toThrow(message);
  });
});
