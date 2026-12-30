import assert from 'node:assert/strict';
import test from 'node:test';
import { diagnosticMessage, diagnosticRange } from '../src/dsl/diagnostic.ts';

test('MA diagnostic keeps lexer byte offsets, editor offsets and visible columns distinct', () => {
  const raw = '\n  均线:=ma(REF(C,1),  );';
  const text = raw.trim();
  const pos = Buffer.byteLength(text.slice(0, text.lastIndexOf(')')));
  const message = '[1000] MA 缺少第二个参数 (pos:' + pos + ')';
  assert.equal(diagnosticRange(text, message).from, text.lastIndexOf(')'));
  assert.equal(diagnosticMessage(raw, message, text), 'MA 缺少第二个参数（第 2 行第 21 列）');
});

test('untrusted or missing positions do not produce line numbers or an editor highlight', () => {
  for (const position of ['', ' (pos:2)', ' (pos:50)', ' (pos:-1)']) {
    const message = '[1000] 语法有误' + position;
    assert.equal(diagnosticRange('均线', message), undefined);
    assert.doesNotMatch(diagnosticMessage('均线', message), /第 \d+ 行/);
  }
  assert.equal(
    diagnosticMessage('C>)', '[1000] unexpected token: ) (pos:2)'),
    '公式语法有误，请检查参数和括号（第 1 行第 3 列）',
  );
});
