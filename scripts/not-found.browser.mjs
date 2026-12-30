import assert from 'node:assert/strict';
import { check } from './research-fixture.browser.mjs';

const unknown = '/missing-quantlab-round-two';

async function visitor(p) {
  await p.addInitScript(() => localStorage.setItem('quantlab-auth', JSON.stringify({
    state: { accessToken: null, refreshToken: null, userId: null, isAuthenticated: false }, version: 0,
  })));
}

// Like research.browser.mjs, but composite translucent text and all ancestor
// backgrounds before measuring against the default white browser canvas.
function measure(element) {
  const rgb = color => color.match(/[\d.]+/g).map(Number);
  const over = (bg, [r, g, b, alpha = 1]) =>
    [r, g, b].map((v, i) => v * alpha + bg[i] * (1 - alpha));
  const luminance = values => values.reduce((sum, channel, i) => {
    const x = channel / 255;
    return sum + [0.2126, 0.7152, 0.0722][i] *
      (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  }, 0);
  const layers = [];
  for (let el = element; el; el = el.parentElement)
    layers.unshift(rgb(getComputedStyle(el).backgroundColor));
  const background = layers.reduce(over, [255, 255, 255]);
  const a = luminance(background);
  const b = luminance(over(background, rgb(getComputedStyle(element).color)));
  const rect = element.getBoundingClientRect();
  return {
    ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
    visible: rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.left >= 0 &&
      rect.right <= innerWidth && rect.bottom <= innerHeight && element.scrollWidth <= element.clientWidth + 1,
  };
}

check('unknown address has readable content across desktop and narrow screens', async ({ p, btn }) => {
  await visitor(p);
  await p.goto(unknown);
  const title = p.getByRole('heading', { name: '404' });
  const description = p.getByText('页面不存在', { exact: true });
  const home = btn('返回首页');
  await home.waitFor();
  for (const [width, height] of [[1366, 768], [851, 800], [390, 844], [320, 640]]) {
    await p.setViewportSize({ width, height });
    await p.evaluate(() => document.fonts.ready);
    const values = await Promise.all([title, description, home].map(el => el.evaluate(measure)));
    const ratios = values.map(v => v.ratio.toFixed(2));
    console.log(width + 'px title / description / home', ratios.join(' / '));
    assert.ok(values.every(v => v.ratio >= 4.5), width + 'px contrast ' + ratios.join('/'));
    assert.ok(values.every(v => v.visible), width + 'px clipped content');
    assert.ok(await title.evaluate(el => {
      if (document.documentElement.scrollWidth > innerWidth) return false;
      for (let ancestor = el.parentElement; ancestor; ancestor = ancestor.parentElement) {
        const rect = ancestor.getBoundingClientRect();
        const color = getComputedStyle(ancestor).backgroundColor.match(/[\d.]+/g).map(Number);
        if (color.length === 4 && color[3] < 1) continue;
        return rect.top <= 0 && rect.bottom >= innerHeight && rect.left <= 0 &&
          rect.right >= innerWidth && color.slice(0, 3).every(c => c < 80);
      }
      return false;
    }), width + 'px dark background must cover the viewport');
  }
});

check('guest returns home with one keyboard activation', async ({ p, btn }) => {
  await visitor(p);
  await p.goto(unknown);
  const home = btn('返回首页');
  await home.waitFor();
  const before = await p.evaluate(() => history.length);
  await p.keyboard.press('Tab');
  assert.ok(await home.evaluate(el => el.matches(':focus-visible') &&
    getComputedStyle(el).outlineStyle !== 'none' && parseFloat(getComputedStyle(el).outlineWidth) > 0));
  await p.keyboard.press('Enter');
  await p.waitForURL(url => url.pathname === '/');
  await p.locator('.public-shell').waitFor();
  assert.equal(await p.evaluate(() => history.length), before + 1);
});

check('signed-in touch returns to the workspace and keeps the session', async ({ p, btn }) => {
  await p.goto(unknown);
  await btn('返回首页').tap();
  await p.waitForURL(url => url.pathname === '/workspace');
  await p.locator('.app-shell').waitFor();
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('quantlab-auth')).state.userId), 71);
}, true);

check('matched missing post and protected training keep their own handlers', async ({ p, see }) => {
  await visitor(p);
  await p.route('**/community/contents/999', r =>
    r.fulfill({ status: 404, json: { code: 40001, message: 'removed' } }));
  await p.goto('/community/999');
  await see('内容不存在或未公开');
  assert.equal(await p.getByText('页面不存在').count(), 0);
  await p.goto('/trainings');
  await p.waitForURL('**/login?*');
  assert.equal(new URL(p.url()).searchParams.get('next'), '/trainings');
  assert.equal(await p.getByText('页面不存在').count(), 0);
});
