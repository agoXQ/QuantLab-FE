import test from 'node:test';
import assert from 'node:assert/strict';
import { singlePane, volumeTick } from '../src/components/singlePane.ts';

for (const [available, header] of [[160, 36], [216.5, 64.2], [709, 32]]) {
  test('single pane ' + available + ' / ' + header, () => {
    const { main, sub, top, bottom } = singlePane(available, header);
    assert.ok(main >= 220);
    assert.equal(sub, Math.max(128, Math.ceil(header) + 92));
    assert.ok(top >= header + 4);
    assert.ok(sub - top - bottom >= 80);
    assert.ok(main + sub <= Math.max(available + 2, 222 + sub));
  });
}

test('volume axis keeps small counts and abbreviates large values', () => {
  assert.equal(volumeTick(4321), '4321');
  assert.equal(volumeTick(10500), '1.05万');
  assert.equal(volumeTick(50000000), '5000万');
});
