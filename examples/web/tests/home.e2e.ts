import { test, expect } from 'e2e';

test('example.com loads', async ({ app, screen }) => {
  await app.open('/');
  await expect(screen.getByRole('link', { name: 'Learn more' })).toBeVisible();
});
