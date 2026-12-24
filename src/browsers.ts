/** TestingBot's hosted Chrome and Edge as a `BrowserProvider` for the web engine. */
import type { BrowserProvider } from '@e2e-dev/web';
import { ConfigurationError, rejectUnknownKeys, validateJsonValue } from 'e2e/engine';
import { testingbotCredentials } from './credentials.ts';
import { defaultSessionName } from './dashboard.ts';

/** The browsers the web engine can attach to over CDP: the Chromium ones. */
export type TestingBotBrowserName = 'chrome' | 'edge';

export interface TestingBotBrowsersOptions {
  /** `chrome` when absent. */
  readonly browserName?: TestingBotBrowserName | undefined;
  /**
   * `browserVersion` (`latest`, `latest-1`, `140`) and `platform` (`WIN11`,
   * `WIN10`, `SEQUOIA`, `LINUX`, ...), sent next to `browserName`, plus any
   * `tb:options` field: `screen-resolution`, `timeZone`, `geoCountryCode`,
   * `tunnelIdentifier`, `screenrecorder`, `public`, `extra`, and the rest
   * TestingBot takes. `browserVersion` defaults to `latest`, `platform` to
   * `WIN11`, `build` to the run id, the idle `timeout` to 600 seconds and
   * `maxduration` to 7200 seconds. `key`, `secret`, and `name` are not
   * accepted: the provider sets them, from `TESTINGBOT_KEY`,
   * `TESTINGBOT_SECRET`, and the run.
   */
  readonly capabilities?: Readonly<Record<string, unknown>> | undefined;
}

const OPTION_KEYS = Object.keys({ browserName: true, capabilities: true } satisfies Record<keyof TestingBotBrowsersOptions, true>);
const BROWSERS: readonly TestingBotBrowserName[] = ['chrome', 'edge'];
const RESERVED_CAPABILITIES = ['key', 'secret', 'name'];
/** Capabilities that sit next to `tb:options` rather than inside it. */
const TOP_LEVEL_CAPABILITIES = ['browserVersion', 'platform'];
const CDP_ENDPOINT = 'wss://cloud.testingbot.com/puppeteer';
const DEFAULTS = {
  browserVersion: 'latest',
  platform: 'WIN11',
  // A worker-scoped session stays open for the whole run, with gaps between tests:
  // TestingBot's defaults (90 s idle, 300 s in all) would end it under a slow suite.
  timeout: 600,
  maxduration: 7200,
};

/**
 * TestingBot browsers for `web({ browser: testingbotBrowsers() })`: one
 * session per worker slot. A TestingBot CDP session is its websocket:
 * connecting to the endpoint starts it and closing the connection ends it,
 * so `acquire` only builds the URL and `release` has nothing to call. The
 * key and secret come from the run's environment and never appear in a log
 * line.
 */
export function testingbotBrowsers(options: TestingBotBrowsersOptions = {}): BrowserProvider {
  rejectUnknownKeys('testingbotBrowsers()', options, OPTION_KEYS);
  // Only an absent value takes the default: `null` from a JavaScript config is refused like any other.
  const browserName = options.browserName === undefined ? 'chrome' : options.browserName;
  if (!BROWSERS.includes(browserName)) {
    throw new ConfigurationError(
      'INVALID_CONFIG',
      `testingbotBrowsers: \`browserName\` must be one of ${BROWSERS.join(', ')}, got ${JSON.stringify(browserName)}; Firefox and Safari have no CDP endpoint the web engine can attach to`,
    );
  }
  const capabilities = options.capabilities === undefined ? {} : options.capabilities;
  if (!isPlainObject(capabilities)) {
    throw new ConfigurationError('INVALID_CONFIG', 'testingbotBrowsers: `capabilities` must be an object of capabilities and `tb:options` fields');
  }
  // An undefined value would replace a default and then vanish from the JSON.
  const defined = Object.fromEntries(Object.entries(capabilities).filter(([, value]) => value !== undefined));
  for (const [key, value] of Object.entries(defined)) {
    try {
      validateJsonValue(value, `testingbotBrowsers: \`capabilities.${key}\``);
    } catch (error) {
      if (error instanceof ConfigurationError) throw error;
      throw new ConfigurationError('INVALID_CONFIG', error instanceof Error ? error.message : String(error));
    }
  }
  if ('tb:options' in capabilities) {
    throw new ConfigurationError('INVALID_CONFIG', 'testingbotBrowsers: pass `tb:options` fields directly in `capabilities`, not nested under `tb:options`');
  }
  if ('browserName' in capabilities) {
    throw new ConfigurationError('INVALID_CONFIG', 'testingbotBrowsers: set `browserName` as an option, not in `capabilities`');
  }
  const reserved = RESERVED_CAPABILITIES.filter((key) => key in capabilities);
  if (reserved.length > 0) {
    throw new ConfigurationError(
      'INVALID_CONFIG',
      `testingbotBrowsers: \`capabilities\` cannot set ${reserved.map((key) => `\`${key}\``).join(', ')}; the provider names each session, and reads TESTINGBOT_KEY and TESTINGBOT_SECRET from the environment`,
    );
  }
  const topLevel: Record<string, unknown> = { browserVersion: DEFAULTS.browserVersion, platform: DEFAULTS.platform };
  const tbCapabilities: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(defined)) {
    if (TOP_LEVEL_CAPABILITIES.includes(key)) topLevel[key] = value;
    else tbCapabilities[key] = value;
  }
  // TestingBot's docs spell the overall limit both ways; whichever the config uses replaces the default.
  const maxDuration = 'maxDuration' in tbCapabilities || 'maxduration' in tbCapabilities ? {} : { maxduration: DEFAULTS.maxduration };

  return {
    name: 'testingbot-browsers',
    async acquire(request) {
      const { key, secret } = testingbotCredentials(request.env);
      const name = defaultSessionName(request);
      const tbOptions = {
        build: request.runId,
        timeout: DEFAULTS.timeout,
        ...maxDuration,
        ...tbCapabilities,
        name,
        key,
        secret,
      };
      request.log(`TestingBot session "${name}" in build "${String(tbOptions.build)}"`);
      const caps = { browserName, ...topLevel, 'tb:options': tbOptions };
      return {
        id: `${request.targetName}:slot-${request.slot + 1}`,
        cdpEndpoint: `${CDP_ENDPOINT}?capabilities=${encodeURIComponent(JSON.stringify(caps))}`,
      };
    },
    async release() {
      // Closing the CDP connection, which the engine does, ends the TestingBot session.
    },
  };
}

/** A plain object: not null, an array, a Map, a Date, or another class instance. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
