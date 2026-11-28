/**
 * TestingBot's real devices, iOS simulators, and Android emulators as a
 * `DeviceProvider` for the mobile engine. Each lease comes from its own
 * agent-device daemon, which loads the TestingBot plugin this package ships
 * (`agent-device-plugin/`) and runs the session over TestingBot's Appium hub.
 */
import { isAbsolute, resolve } from 'node:path';
import type { DeviceProvider, DeviceRequest } from '@e2e-dev/mobile';
import { agentDeviceLeases, agentDevicePlugin } from '@e2e-dev/mobile/lease';
import { ConfigurationError, rejectUnknownKeys } from 'e2e/engine';
import { testingbotApiEndpoint, uploadApp } from './api.ts';
import { TESTINGBOT_KEY, TESTINGBOT_SECRET, testingbotCredentials, type TestingBotCredentials } from './credentials.ts';
import { slotSessionName } from './dashboard.ts';

/** What `testingbot()` takes: the device, its OS version, and the app TestingBot installs on it. */
export interface TestingBotOptions {
  /** Device name as TestingBot lists it, or a pattern it matches: `iPhone 16`, `Pixel 8`, `Galaxy S.*`. */
  readonly device: string;
  /** OS version as TestingBot lists it for that device: `18.0`, `14`. */
  readonly osVersion: string;
  /**
   * The build TestingBot installs on every session: a `tb://` app URL from
   * TestingBot Storage, an `https` URL TestingBot downloads, or a local path,
   * resolved against the project root and uploaded once per run.
   */
  readonly app: string;
  /** `'virtual'` (default) for a simulator or emulator, `'real'` for a real device. */
  readonly deviceType?: 'virtual' | 'real' | undefined;
  /** Dashboard build the sessions are grouped under. Defaults to the run id. */
  readonly build?: string | undefined;
  /**
   * Name of every session on the dashboard, with `-<slot>` appended when the
   * target leases more than one device. Defaults to `e2e-<run id>-<target>-<slot>`.
   */
  readonly sessionName?: string | undefined;
  /** Orientation the device starts in; absent, the device's default. */
  readonly orientation?: 'portrait' | 'landscape' | undefined;
  /** Country the device's traffic geolocates to, as a code TestingBot takes: `US`, `DE`, or `*` for a random one. */
  readonly geoLocation?: string | undefined;
  /** The device's time zone, as a zone name: `Europe/Brussels`, `Etc/UTC`. */
  readonly timezone?: string | undefined;
  /** The device's language, as a language code: `fr`. */
  readonly language?: string | undefined;
  /** The device's locale: `fr_CA`. */
  readonly locale?: string | undefined;
  /** Appium version TestingBot starts for the session (`3.2.2`, `latest`); absent, its default. */
  readonly appiumVersion?: string | undefined;
}

/** agent-device's name for TestingBot, as the lease provider and the tenant. */
const PROVIDER = 'testingbot';
const LABEL = 'TestingBot';
/** The agent-device plugin this package ships; a file URL, since the plugin is not installed under its own name. */
const plugin = agentDevicePlugin(new URL('../agent-device-plugin/agent-device.js', import.meta.url).href);

const DEVICE_TYPES = new Set(['virtual', 'real']);
const ORIENTATIONS = new Set(['portrait', 'landscape']);
/** Each device-feature option and the agent-device lease key it is allocated under. */
const DEVICE_FEATURES = {
  orientation: 'providerDeviceOrientation',
  geoLocation: 'providerGeoLocation',
  timezone: 'providerTimezone',
  language: 'providerLanguage',
  locale: 'providerLocale',
  appiumVersion: 'providerAppiumVersion',
} as const;
const OPTIONAL_STRING_KEYS = ['build', 'sessionName', ...(Object.keys(DEVICE_FEATURES) as (keyof typeof DEVICE_FEATURES)[])] as const;
/** Every option `testingbot()` takes, kept equal to `TestingBotOptions` by the compiler. */
const OPTION_KEYS = Object.keys({
  device: true,
  osVersion: true,
  app: true,
  deviceType: true,
  build: true,
  sessionName: true,
  orientation: true,
  geoLocation: true,
  timezone: true,
  language: true,
  locale: true,
  appiumVersion: true,
} satisfies Record<keyof TestingBotOptions, true>);

/**
 * TestingBot devices for `mobile({ device: testingbot({ device, osVersion, app }) })`:
 * one hosted device and isolated agent-device daemon per worker slot.
 * Allocating the lease starts the TestingBot session, which installs `app`;
 * releasing it stops the daemon, which ends the session.
 */
/**
 * Local builds uploaded in this process, by run, API endpoint, account, and
 * file: every slot and every target of a run that installs the same file
 * shares one `tb://` URL. A failed upload is forgotten, so the next lease
 * tries again. Kept on `globalThis`, since e2e may load the config, and
 * with it this module, once per target.
 */
const uploads: Map<string, Promise<string>> = ((globalThis as Record<symbol, unknown>)[Symbol.for('@testingbot/e2e.uploads')] ??=
  new Map<string, Promise<string>>()) as Map<string, Promise<string>>;

export function testingbot(options: TestingBotOptions): DeviceProvider {
  if (typeof options !== 'object' || options === null || Array.isArray(options)) {
    throw new ConfigurationError('INVALID_CONFIG', 'testingbot: options must be an object with `device`, `osVersion`, and `app`');
  }
  rejectUnknownKeys('testingbot()', options, OPTION_KEYS);
  for (const key of ['device', 'osVersion', 'app'] as const) {
    const value: unknown = options[key];
    if (typeof value !== 'string' || value.trim() === '') {
      throw new ConfigurationError('INVALID_CONFIG', `testingbot: \`${key}\` is required, as a non-empty string`);
    }
  }
  // Only an absent value takes the default: `null` from a JavaScript config is refused like any other.
  const deviceType = options.deviceType === undefined ? 'virtual' : options.deviceType;
  if (!DEVICE_TYPES.has(deviceType)) {
    throw new ConfigurationError('INVALID_CONFIG', `testingbot: \`deviceType\` must be 'virtual' or 'real', not ${JSON.stringify(deviceType)}`);
  }
  for (const key of OPTIONAL_STRING_KEYS) {
    const value: unknown = options[key];
    if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
      throw new ConfigurationError('INVALID_CONFIG', `testingbot: \`${key}\` must be a non-empty string`);
    }
  }
  if (options.orientation !== undefined && !ORIENTATIONS.has(options.orientation)) {
    throw new ConfigurationError(
      'INVALID_CONFIG',
      `testingbot: \`orientation\` must be 'portrait' or 'landscape', not ${JSON.stringify(options.orientation)}`,
    );
  }
  if (/^http:\/\//i.test(options.app)) {
    throw new ConfigurationError('INVALID_CONFIG', 'testingbot: `app` must be a `tb://` app URL, an https URL, or a local path, not a plain http URL');
  }
  const deviceFeatures: Record<string, string> = {};
  for (const [key, leaseKey] of Object.entries(DEVICE_FEATURES)) {
    const value = options[key as keyof typeof DEVICE_FEATURES];
    if (value !== undefined) deviceFeatures[leaseKey] = value;
  }
  const { device, osVersion, app, build, sessionName } = options;
  const leases = agentDeviceLeases({ provider: PROVIDER, label: LABEL });

  function providerApp(request: DeviceRequest, credentials: TestingBotCredentials): Promise<string> {
    if (/^(tb|https):\/\//i.test(app)) return Promise.resolve(app);
    const file = isAbsolute(app) ? app : resolve(request.projectRoot, app);
    const endpoint = testingbotApiEndpoint(request.env);
    const cacheKey = JSON.stringify([request.runId, endpoint, credentials.key, file]);
    const cached = uploads.get(cacheKey);
    if (cached) return cached;
    const url = uploadApp(endpoint, credentials, file, request.signal);
    uploads.set(cacheKey, url);
    url.then(
      (tbUrl) => {
        try {
          request.log(`uploaded ${app} to TestingBot Storage as ${tbUrl}`);
        } catch {
          // The run's log may be closed by now.
        }
      },
      () => {
        if (uploads.get(cacheKey) === url) uploads.delete(cacheKey);
      },
    );
    return url;
  }

  return {
    name: PROVIDER,
    async acquire(request) {
      plugin.assertVersion(request.agentDeviceVersion);
      if (request.appPath !== undefined) {
        throw new Error("TestingBot installs the app from `app`; leave the target's `app.appPath` out");
      }
      const credentials = testingbotCredentials(request.env);
      request.signal.throwIfAborted();
      const appUrl = await providerApp(request, credentials);
      request.signal.throwIfAborted();
      const selectors = {
        device,
        providerOsVersion: osVersion,
        providerApp: appUrl,
        providerDeviceType: deviceType,
        providerBuild: build ?? request.runId,
        providerSessionName: slotSessionName(sessionName, request),
        ...deviceFeatures,
      };
      try {
        return await leases.acquire(request, {
          env: { [TESTINGBOT_KEY]: credentials.key, [TESTINGBOT_SECRET]: credentials.secret },
          selectors,
          summary: `${device}, ${request.platform} ${osVersion} (${deviceType}); session ${selectors.providerSessionName} started`,
          prepareHome: plugin.prepareHome,
        });
      } catch (error) {
        throw withQueueHint(error);
      }
    },
    release: (lease, context) => leases.release(lease, context),
  };
}

/**
 * agent-device gives up on a session TestingBot has not started within its
 * lease window (5 minutes). TestingBot queues a session while the device is
 * busy or the account is at its parallel limit, and a run holds every device
 * it leased until it ends, so the usual cause is a run that leases more
 * devices than the plan runs at once.
 */
function withQueueHint(error: unknown): unknown {
  if (!(error instanceof Error) || !/did not create the WebDriver session/.test(error.message)) return error;
  error.message +=
    ' TestingBot queues a session while the device is busy or your account is at its parallel limit; a run holds' +
    " every device it leases, so keep `workers` times the TestingBot targets within your plan's parallel mobile sessions," +
    ' or pick a device that is free (https://testingbot.com/support/devices).';
  return error;
}

