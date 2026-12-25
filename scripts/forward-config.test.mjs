import { resolveConfig } from 'vite';
import assert from 'node:assert/strict';
import test from 'node:test';

test('production includes paper trading without shell configuration', async () => {
  delete process.env.VITE_FORWARD_ENABLED;
  const config = await resolveConfig({}, 'build', 'production');
  assert.equal(config.env.VITE_FORWARD_ENABLED, 'true');
});
for (const value of ['false', '']) {
  test('production rejects ' + JSON.stringify(value), async () => {
    process.env.VITE_FORWARD_ENABLED = value;
    await assert.rejects(resolveConfig({}, 'build', 'production'), /VITE_FORWARD_ENABLED/);
    const config = await resolveConfig({}, 'serve', 'development');
    assert.equal(config.env.VITE_FORWARD_ENABLED, value);
  });
}
