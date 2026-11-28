import type { E2EConfig } from 'e2e';
import { mobile } from '@e2e-dev/mobile';
import { testingbot } from '@testingbot/e2e';

// TestingBot's sample calculator app. Point these at your own builds: a tb:// URL
// from TestingBot Storage, an https URL, or a local path (uploaded once per run).
const apk = process.env.ANDROID_APP ?? 'https://testingbot.com/appium/sample.apk';
const simulatorApp = process.env.IOS_SIMULATOR_APP ?? 'https://testingbot.com/appium/sample.zip';
const ipa = process.env.IOS_APP ?? 'https://testingbot.com/appium/sample.ipa';
const androidBundleId = process.env.ANDROID_BUNDLE_ID ?? 'com.sampleapp';
const iosBundleId = process.env.IOS_BUNDLE_ID ?? 'org.reactjs.native.example.SampleApp';

export default {
  targets: [
    {
      name: 'android-emulator',
      engine: mobile({
        platform: 'android',
        device: testingbot({ device: 'Pixel 8', osVersion: '14', app: apk, timezone: 'Europe/Brussels', orientation: 'portrait' }),
      }),
      app: { bundleId: androidBundleId },
    },
    {
      name: 'android-real',
      engine: mobile({
        platform: 'android',
        device: testingbot({ device: 'Galaxy S24', osVersion: '14.0', app: apk, deviceType: 'real' }),
      }),
      app: { bundleId: androidBundleId },
    },
    {
      name: 'ios-simulator',
      engine: mobile({
        platform: 'ios',
        device: testingbot({ device: 'iPhone 16', osVersion: '18.6', app: simulatorApp }),
      }),
      app: { bundleId: iosBundleId },
    },
    {
      name: 'ios-real',
      engine: mobile({
        platform: 'ios',
        device: testingbot({ device: 'iPhone 16', osVersion: '26.5', app: ipa, deviceType: 'real' }),
      }),
      app: { bundleId: iosBundleId },
    },
  ],
  // A run holds every device it leases until it ends, so keep workers times
  // targets within your plan's parallel sessions: run these in pairs on a
  // two-session plan (`npx e2e run --target android-emulator --target android-real`).
  workers: 1,
  // Real devices answer some WebDriver calls slowly enough to miss
  // agent-device's per-step budget now and then.
  retries: 1,
} satisfies E2EConfig;
