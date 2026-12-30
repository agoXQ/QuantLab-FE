import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { jobLabel, jobColor, orderLabel, reason, sideLabel, sideColor, signalLabel } from '../src/features/research/shared/backtestLabels.ts';

test('task, order and direction vocabularies stay separate', () => {
  assert.deepEqual(['CREATED','QUEUED','RUNNING','COMPLETED','SUCCESS','FAILED','CANCELLED'].map(jobLabel),
    ['已创建','排队中','运行中','已完成','已完成','失败','已取消']);
  assert.deepEqual(['PENDING','FILLED','REJECTED','CANCELED','CANCELLED'].map(orderLabel),
    ['待成交','已成交','已拒绝','已取消','已取消']);
  assert.deepEqual(['BUY','SELL'].map(sideLabel), ['买入','卖出']);
  assert.deepEqual(['BUY','SELL','HOLD'].map(signalLabel), ['买入','卖出','观望']);
});

test('unknown values retain their raw code and missing values carry no color', () => {
  for (const f of [jobLabel, orderLabel, sideLabel, signalLabel]) {
    for (const missing of [undefined, null, '', '  ']) assert.equal(f(missing), '—');
    const raw = f === jobLabel ? 'PENDING' : f === orderLabel ? 'SUCCESS' : 'FILLED';
    const markup = renderToStaticMarkup(f(raw));
    assert.match(markup, /未知(方向|状态)/);
    assert.ok(markup.includes(raw));
    assert.match(renderToStaticMarkup(f(123)), /未知(方向|状态).*123/);
  }
  for (const value of [undefined, 'OTHER', 'constructor']) {
    assert.equal(sideColor(value), 'default');
    assert.equal(jobColor(value), 'default');
  }
});

test('order reasons distinguish batches, targets and existing signal or budget decisions', () => {
  assert.deepEqual(['entry: 1','entry:1','add:2','trim:1','add:2 target=100','trim:1 target=0'].map(reason),
    ['第 1 批建仓','第 1 批建仓','第 2 批加仓','第 1 批减仓','第 2 批加仓（目标 100 股）','第 1 批减仓（目标 0 股）']);
  assert.deepEqual(['entry','add','trim','exit','liquidate','rebalance target=100','rotate_out'].map(reason),
    ['建仓','加仓','减仓','清仓','强制清仓','调仓（目标 100 股）','换股移出']);
  assert.deepEqual(['below_lot','no_price','no_budget','budget_gap','entry_condition_false','held_or_pending','not_selected'].map(reason),
    ['不足一手','无报价','无可用预算','超出预算','未满足买入条件','持有或待成交','未入选']);
  assert.deepEqual(['buy_rule','sell_rule','ranking_rule','no_bar','halted','limit_up','limit_down'].map(reason),
    ['买入规则','卖出规则','排序规则','无有效行情','停牌','涨停','跌停']);
});

test('incomplete or free text reasons stay intact, unknown protocol values are inspectable', () => {
  for (const missing of [undefined, null, '', '  ']) assert.equal(reason(missing), '—');
  for (const raw of ['已选：原因 1','策略: 2 target=33','memo: 1','my_pick','entry:0','exit:2','entry:1 altered','rebalance target=-1','test memo target=100','constructor'])
    assert.equal(reason(raw), raw);
  assert.match(renderToStaticMarkup(reason('new_action:2 target=100')), /其他原因.*new_action:2 target=100/);
});
