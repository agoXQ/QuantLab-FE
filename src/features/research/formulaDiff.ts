export type Fragment = { text: string; changed: boolean };
export type TextDiff = { before: Fragment[]; after: Fragment[]; coarse: boolean; whitespace: boolean };
export const normalize = (text: string) => text.replace(/\r\n?/g, '\n');

// Keep the original spelling, including whitespace, comments and unrecognized characters.
function tokens(text: string) {
  return (
    text.match(
      /[\p{L}_][\p{L}\p{N}_]*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|>=|<=|<>|!=|==|:=|&&|\|\||[^\S\n]+|./gsu,
    ) ?? []
  );
}
function append(side: Fragment[], text: string, changed = false) {
  if (!text) return;
  const last = side.at(-1);
  if (last && last.changed === changed) last.text += text;
  else side.push({ text, changed });
}
function uniqueLines(lines: string[]) {
  const indexes = new Map<string, number>();
  lines.forEach((line, i) => indexes.set(line, indexes.has(line) ? -1 : i));
  return indexes;
}

// The caller shares the cell budget across every changed field in one pair.
export function diffText(original: string, updated: string, budget = { cells: 250000 }): TextDiff {
  const before: Fragment[] = [],
    after: Fragment[] = [];
  let coarse = false;
  const a = normalize(original),
    b = normalize(updated);
  function common(text: string) {
    append(before, text);
    append(after, text);
  }
  function compare(left: string, right: string, splitLines: boolean) {
    if (left === right) return common(left);
    if (!left || !right) {
      append(before, left, true);
      append(after, right, true);
      return;
    }
    const x = tokens(left),
      y = tokens(right);
    let start = 0,
      m = x.length,
      n = y.length;
    while (start < m && start < n && x[start] === y[start]) start++;
    while (m > start && n > start && x[m - 1] === y[n - 1]) {
      m--;
      n--;
    }
    common(x.slice(0, start).join(''));
    const cells = (m - start) * (n - start);
    if (!cells) {
      append(before, x.slice(start, m).join(''), true);
      append(after, y.slice(start, n).join(''), true);
    } else if (cells <= budget.cells) {
      budget.cells -= cells;
      // Suffix LCS. Resolve ties consistently in the canonical version order.
      const stride = n - start + 1;
      const table = new Uint32Array((m - start + 1) * stride);
      const offset = (i: number, j: number) => (i - start) * stride + j - start;
      for (let i = m - 1; i >= start; i--)
        for (let j = n - 1; j >= start; j--) {
          const k = offset(i, j);
          table[k] = x[i] === y[j] ? table[k + stride + 1] + 1 : Math.max(table[k + stride], table[k + 1]);
        }
      let i = start,
        j = start;
      while (i < m || j < n) {
        const k = offset(i, j);
        if (i < m && j < n && x[i] === y[j]) {
          common(x[i++]);
          j++;
        } else if (i < m && (j === n || table[k + stride] >= table[k + 1])) append(before, x[i++], true);
        else append(after, y[j++], true);
      }
    } else {
      const l = x.slice(start, m).join(''),
        r = y.slice(start, n).join('');
      if (splitLines && l.includes('\n') && r.includes('\n')) {
        const lines = l.split(/(?<=\n)/),
          other = r.split(/(?<=\n)/);
        const li = uniqueLines(lines),
          ri = uniqueLines(other);
        let p = 0,
          q = 0;
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i],
            j = ri.get(line);
          if (li.get(line) !== i || j === undefined || j < q) continue;
          compare(lines.slice(p, i).join(''), other.slice(q, j).join(''), false);
          common(line);
          p = i + 1;
          q = j + 1;
        }
        compare(lines.slice(p).join(''), other.slice(q).join(''), false);
      } else {
        coarse = true;
        append(before, l, true);
        append(after, r, true);
      }
    }
    common(x.slice(m).join(''));
  }
  compare(a, b, true);
  return { before, after, coarse, whitespace: a !== b && a.replace(/\s/g, '') === b.replace(/\s/g, '') };
}
