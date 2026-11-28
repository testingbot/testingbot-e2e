/**
 * `@testingbot/e2e` public surface: `testingbot()`, a device provider that
 * leases TestingBot real devices, iOS simulators, and Android emulators for
 * `@e2e-dev/mobile`. `testingbotBrowsers()`, for TestingBot's hosted Chrome
 * and Edge on `@e2e-dev/web`, is exported from `@testingbot/e2e/web`, so a
 * project installs only the engine it uses.
 */
export { testingbot } from './provider.ts';
export type { TestingBotOptions } from './provider.ts';
