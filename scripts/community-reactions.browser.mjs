import assert from 'node:assert/strict';
import { chromium } from 'playwright';

// Run via the gateway's TestCommunityReactionsBrowser against isolated PostgreSQL.
const gateway = process.env.COMMUNITY_GATEWAY;
const baseURL = process.env.COMMUNITY_BASE_URL || 'http://127.0.0.1:5193';
for (const url of [gateway, baseURL]) assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
const account = userId => JSON.stringify({
  state: { userId, accessToken: userId === 1 ? process.env.COMMUNITY_TEST_A : process.env.COMMUNITY_TEST_B,
    refreshToken: 'test-'+userId, isAuthenticated: true }, version: 0,
});
const browser = await chromium.launch();
const p = await browser.newPage({ baseURL, viewport: {width: 1100,height: 690} });
p.setDefaultTimeout(6500);
const btn = (name) => p.getByRole('button', {name}).first();
const fav = () => btn(/收藏/);
const like = () => btn(/点赞/);
const writes = [];
const reads = [];
const waitForState = async (button, value) => {
  await p.waitForFunction(([selector,n]) => {
    const el = document.querySelector('button[aria-label$="' + selector.slice(-2) + '"]');
    return el && el.getAttribute('aria-label') === selector && !el.disabled && el.textContent.trim().endsWith(n);
  }, [button,value]);
};
const state = (name,count) => waitForState(name, String(count));
const switchUser = id => p.evaluate(data => {
  if (data) localStorage.setItem('quantlab-auth', data);
  else localStorage.removeItem('quantlab-auth');
  window.dispatchEvent(new StorageEvent('storage', {key: 'quantlab-auth', newValue: data}));
}, id ? account(id) : null);
let failure = '', failRead = '', empty = false;
let releaseRefresh;
const refreshGate = new Promise(resolve => { releaseRefresh = resolve; });
await p.addInitScript((auth) => {
  if(!sessionStorage.getItem('initialized')){
    localStorage.setItem('quantlab-auth',auth);
    sessionStorage.setItem('initialized','1');
  }
}, account(1));
await p.route('**/api/v1/**', async route => {
  const req = route.request();
  const {pathname, search} = new URL(req.url());
  if (pathname.endsWith('/users/token/refresh')) {
    await refreshGate;
    return route.fulfill({json:{code:0, data:{user_id:1, access_token:process.env.COMMUNITY_TEST_A, refresh_token:'test-1-next'}}});
  }
  if (!pathname.startsWith('/api/v1/community/')) return route.fulfill({json:{code:0,data:{items:[]}}});
  if (empty && pathname.endsWith('/feed')) return route.fulfill({json:{code:0,data:{items:[]}}});
  if (pathname.endsWith('/reactions')) {
    reads.push(search);
    if (failRead === 'offline') return route.abort();
    if (failRead === 'missing') return route.fulfill({json:{code:0,data:{items:[]}}});
  }
  if (req.method() !== 'GET') {
    writes.push(req.method()+' '+pathname.split('/').at(-1));
    if (failure === 'expired') return route.fulfill({status:401,json:{code:30001,message:'login required'}});
    if (failure === 'reject') return route.fulfill({status:400,json:{code:10001,message:'invalid parameter'}});
    if (failure === 'withdrawn') return route.fulfill({status:404,json:{code:40001,message:'removed'}});
    if (failure === 'before') return route.abort();
    if (failure === 'after') {
      await route.fetch({ url: gateway + pathname + search });
      failRead = 'offline';
      return route.abort();
    }
  }
  const response = await route.fetch({ url: gateway + pathname + search });
  await route.fulfill({ response });
});
try {
  await p.goto('/community');
  await p.getByRole('link', {name:'post 1',exact:true}).waitFor();
  assert.match(await fav().innerText(),/1/);
  await fav().click();
  await p.waitForFunction(() => document.querySelector('button[aria-label$="收藏"]')?.textContent.includes('2'));
  await p.getByRole('link', {name:'post 1',exact:true}).click();
  await p.getByRole('textbox',{name:'评论内容'}).fill('保留草稿');
  const second = p.waitForRequest(r => r.url().endsWith('/favorites'));
  await fav().click();
  assert.equal((await second).method(), 'DELETE', 'detail must cancel the list favorite');
  await state('收藏',1);
  await btn(/返回社区/).click();
  await state('收藏',1);
  await p.reload();
  await state('收藏',1);
  assert.deepEqual(writes,['POST favorites','DELETE favorites']);
  console.log('favorite 1→2→1 and reload');
  await switchUser(2);
  await state('取消收藏',1);
  await switchUser(1);
  await state('收藏',1);
  const pages = reads.length;
  await btn('加载更多').click();
  await p.waitForFunction(() => document.querySelectorAll('button[aria-label$="收藏"]:enabled').length === 40);
  assert.equal(reads.length-pages,1, 'one extra batch per page');
  assert.equal(new URLSearchParams(reads.at(-1)).get('ids').split(',').length,20);
  await p.getByRole('link', {name:'post 1',exact:true}).click();
  await state('收藏',1);
  await fav().click();
  await state('取消收藏',2);
  const comment = p.getByRole('textbox',{name:'评论内容'});
  await comment.fill('仍然保留');
  const scroll = await p.evaluate(() => document.scrollingElement.scrollTop);
  await like().evaluate(el => { el.click(); el.click(); });
  await state('取消点赞',1);
  assert.equal(await comment.inputValue(),'仍然保留');
  assert.equal(await p.evaluate(() => document.scrollingElement.scrollTop),scroll);
  await state('取消收藏',2);
  await btn('返回社区').click();
  await state('取消点赞',1);
  await like().press('Enter');
  await state('点赞',0);
  await p.getByRole('link', {name:'post 1',exact:true}).click();
  await state('点赞',0);
  await state('取消收藏',2);
  assert.deepEqual(writes.slice(2),['POST favorites','POST likes','DELETE likes']);
  console.log('two viewers, next page, double click, keyboard, likes 0→1→0, draft and position');

  failure = 'reject';
  await like().click();
  await p.getByText('操作未完成，请重试').first().waitFor();
  await state('点赞',0);
  await state('取消收藏',2);
  failure = 'before';
  const readBack = p.waitForResponse(r=>r.url().includes('reactions?'));
  await like().click();
  await readBack;
  await state('点赞',0);
  failure = 'after';
  await like().click();
  await btn(/重新核对/).waitFor();
  assert.ok(await like().isDisabled());
  assert.ok(await fav().isDisabled());
  failure = '';
  failRead = '';
  await btn(/重新核对/).click();
  await state('取消点赞',1);
  assert.deepEqual(writes.slice(5),['POST likes','POST likes','POST likes']);
  failRead = 'missing';
  await p.reload();
  await btn(/重新核对/).waitFor();
  assert.ok(await like().isDisabled());
  failRead = '';
  await btn(/重新核对/).click();
  await state('取消点赞',1);
  console.log('reject, lost request, lost response, failed read-back, missing item, safe retry');

  failure = 'expired';
  const renew = p.waitForRequest(r=>r.url().endsWith('/token/refresh'));
  await like().click();
  await renew;
  await switchUser(2);
  failure='';
  releaseRefresh();
  await state('点赞',1);
  await state('取消收藏',2);
  await switchUser(1);
  await state('取消点赞',1);
  assert.deepEqual(writes.slice(8),['DELETE likes']);
  failure = 'withdrawn';
  await fav().click();
  await p.getByText('内容不存在或未公开').first().waitFor();
  assert.equal(await fav().count(), 0);
  empty = true;
  const readCount = reads.length;
  await p.goto('/community');
  await p.getByText('暂无公开内容').waitFor();
  await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(reads.length,readCount,'do not request an empty ID list');
  empty = false;
  const writeCount = writes.length;
  await switchUser(null);
  await p.goto('/community/1?from=test#comments');
  await btn(/登录后收藏/).click();
  await p.waitForURL('**/login?**');
  assert.equal(new URL(p.url()).searchParams.get('next'),'/community/1?from=test#comments');
  await p.goto('/community');
  await btn(/登录后点赞/).click();
  await p.waitForURL('**/login?**');
  assert.equal(new URL(p.url()).searchParams.get('next'),'/community/1');
  assert.equal(writes.length,writeCount);
  console.log('account switched during token refresh, inaccessible post, anonymous login targets');
} finally {
  await browser.close();
}
