import test from 'node:test';
import assert from 'node:assert/strict';
import { singlePane, volumeTick } from '../src/components/singlePane.ts';
import { multiPane } from '../src/components/multiPane.ts';

for (const [available, header] of [
  [160, 36],
  [216.5, 64.2],
  [709, 32],
]) {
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

function verifyLayout(layout, headers, axis = 28, separator = 1, inner = 1) {
  const { main, viewport, height, content, panes, visible } = layout;
  assert.equal(height % 2, 0);
  assert.equal(content % 2, 0);
  assert.equal(main + viewport + separator + axis, height);
  assert.equal(panes.length, headers.length);
  assert.equal(panes.reduce((sum, pane) => sum + pane.height, 0) + inner * (panes.length - 1), content);
  assert.ok(main >= 190 && viewport <= content);
  assert.ok(visible >= 1 && visible <= panes.length);
  for (const [i, pane] of panes.entries()) {
    assert.equal(pane.top, Math.ceil(headers[i]) + 2);
    assert.equal(pane.bottom, 3);
    assert.ok(pane.height - pane.top - pane.bottom - 2 >= 80, 'reserve 2px for chart rounding');
    if (i + visible <= panes.length) {
      const group = panes.slice(i, i + visible);
      const occupied = group.reduce((sum, item) => sum + item.height, 0) + (visible - 1) * inner;
      assert.ok(occupied <= viewport, 'the full group at ' + i + ' must fit');
    }
  }
  assert.equal(viewport < content, visible < panes.length);
}

for (const [height, expected] of [
  [446, [1, 1, 1]],
  [448, [2, 1, 1]],
  [452, [2, 2, 2]],
]) {
  test('double pane fit at ' + height + 'px with 26, 27 and 28px headers', () => {
    for (const [i, count] of expected.entries()) {
      const headers = [26 + i, 26 + i];
      const layout = multiPane(height, 28, headers);
      assert.equal(layout.visible, count, 'header ' + headers[0]);
      assert.equal(layout.height, height);
      verifyLayout(layout, headers);
    }
  });
}

test('fractional pixels never overstate available height or understate a wrapped header', () => {
  assert.equal(multiPane(447.9, 28, [26, 26]).visible, 1);
  assert.equal(multiPane(448, 28, [26.1, 26.1]).visible, 1);
  const headers = [26, 26.1, 76, 27.5];
  for (const [height, count] of [
    [452, 1],
    [500, 2],
    [620, 3],
    [800, 4],
  ]) {
    const layout = multiPane(height, 28, headers);
    assert.equal(layout.visible, count);
    assert.equal(layout.height, height);
    verifyLayout(layout, headers);
    assert.deepEqual(multiPane(height, 28, headers), layout);
  }
});

test('resizing distributes extra space to the price and indicator panes', () => {
  const headers = [28, 28, 28];
  const small = multiPane(590, 30, headers, 2, 2);
  const large = multiPane(790, 30, headers, 2, 2);
  verifyLayout(small, headers, 30, 2, 2);
  verifyLayout(large, headers, 30, 2, 2);
  assert.equal(small.visible, 3);
  assert.ok(large.main > small.main);
  assert.ok(large.panes.every((pane, i) => pane.height > small.panes[i].height));
});

test('a short chart scrolls outside only if even one complete pane would be clipped', () => {
  const headers = [28, 76, 28];
  const layout = multiPane(160, 28, headers);
  verifyLayout(layout, headers);
  assert.equal(layout.visible, 1);
  assert.equal(layout.height, 384);
  assert.deepEqual(multiPane(layout.height, 28, headers), layout);
});

test('waits for usable measurements and leaves zero or one indicator to the existing layout', () => {
  for (const headers of [[], [28], [0, 28], [28, NaN]]) assert.equal(multiPane(452, 28, headers), null);
  assert.equal(multiPane(0, 28, [28, 28]), null);
  assert.equal(multiPane(452, 0, [28, 28]), null);
});
