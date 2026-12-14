import test from 'node:test';
import assert from 'node:assert/strict';
import { singlePane } from '../src/components/singlePane.ts';

for (const [available, header] of [[160, 36], [216.5, 64.2], [709, 32]]) {
  test('single pane ' + available + ' / ' + header, () => {
    const { main, sub, top, bottom } = singlePane(available, header, 304);
    assert.ok(main >= available * 304 / 416);
    assert.ok(top >= header + 4);
    assert.ok(sub - top - bottom >= 80);
    assert.ok(main + sub <= Math.max(available + 2, Math.ceil(available * 304 / 416) + Math.ceil(header) + 92));
  });
}
