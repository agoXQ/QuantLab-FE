// The lexer reports UTF-8 byte offsets. CodeMirror indexes UTF-16 code units.
export function diagnosticRange(text: string, message: string) {
  const position = message.match(/\(pos:(\d+)\)$/);
  if (!position) return;
  const bytes = new TextEncoder().encode(text);
  const offset = Number(position[1]);
  if (offset > bytes.length || (bytes[offset] & 0xc0) === 0x80) return;
  const from = new TextDecoder().decode(bytes.subarray(0, offset)).length;
  const size = (text.codePointAt(from) ?? 0) > 0xffff ? 2 : 1;
  return { from, to: Math.min(from + size, text.length) };
}

// Validation sends the full editor value. Screening sends the trimmed expression.
export function diagnosticMessage(text: string, message: string, submitted = text) {
  const syntax = message.match(/\[1000\] (.+?)(?: \(pos:\d+\))?$/);
  if (!syntax) return message;
  const hint = /\p{Script=Han}/u.test(syntax[1]) ? syntax[1] : '公式语法有误，请检查参数和括号';
  const range = diagnosticRange(submitted, message);
  if (!range) return hint;
  const start = text.indexOf(submitted);
  if (start < 0) return hint;
  const lines = text.slice(0, start + range.from).split('\n');
  return hint + '（第 ' + lines.length + ' 行第 ' + (Array.from(lines.at(-1)!).length + 1) + ' 列）';
}
