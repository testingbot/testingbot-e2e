import { test } from '@e2e-dev/mobile';
import { expect } from 'e2e';

// TestingBot's sample app adds two numbers (https://testingbot.com/appium/sample.apk).
// On iOS, React Native puts each testID on a wrapper and on the field itself,
// so the fields are found by role and name.
test('adds two numbers', async ({ app, screen, device, platform }) => {
  await app.open();
  await screen.getByRole('textbox', { name: 'inputA' }).fill('10');
  await screen.getByRole('textbox', { name: 'inputB' }).fill('5');
  // The Android keyboard covers the result; on iOS it leaves it visible.
  if (platform === 'android') await device.dismissKeyboard();
  await expect(screen.getByRole('textbox', { name: 'sum' })).toHaveValue('15');
});
