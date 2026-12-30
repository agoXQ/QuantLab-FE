import {
  type CompletionContext,
  type CompletionResult,
  autocompletion,
  acceptCompletion,
  closeCompletion,
  nextSnippetField,
  prevSnippetField,
  snippetCompletion,
} from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import { hoverTooltip, keymap } from '@codemirror/view';
import { Prec, type Extension } from '@codemirror/state';
import { sortCategorizedItems } from '@/dsl/categories';
import { DSL_KEYWORDS, catalogueVariables } from './language';
import type { FunctionDefinition } from '@/api/formula';
import { backtestFunctions, suggestNumbers } from './availability';
import { numberedOptions } from './numberedFunctions';

function signature(fn: FunctionDefinition) {
  return `${fn.name}(${fn.params.map(p => p.name).join(', ')})`;
}

function functionInfo(fn: FunctionDefinition) {
  return [
    fn.description,
    fn.backtest_hint ? `回测 · ${fn.backtest_hint}` : '',
    ...fn.params.map(p => `${p.name} · ${p.param_type}`),
    fn.data_dependencies.length ? `数据依赖 · ${fn.data_dependencies.join('、')}` : '',
  ].filter(Boolean).join('\n');
}

// Shared completion source: functions (from live API), built-in variables,
// keywords (AND/OR/NOT/TRUE/FALSE), and local assignments. The
// function/variable lists are injected so the editor stays in sync with
// whatever the backend reports without re-fetching on every keystroke.
export function buildCompletionSource(
  functions: FunctionDefinition[],
  backtest = false,
) {
  const fnCompletions = sortCategorizedItems(functions).map((fn) => {
    const choices = suggestNumbers(backtest, fn) ? numberedOptions(fn.name, functions) : [];
    const snippet = choices.length > 0
      ? fn.name + '(${1:' + choices[0].code + '})'
      : fn.params.length > 0
        ? `${fn.name}(${fn.params.map((p, index) => `\${${index + 1}:${p.name}}`).join(', ')})`
        : `${fn.name}()`;
    return snippetCompletion(snippet, {
      label: fn.name,
      type: 'function' as const,
      detail: `${fn.return_type} · ${signature(fn)}`,
      info: functionInfo(fn),
    });
  });

  const varCompletions = catalogueVariables(functions).map((v) => ({
    label: v.name,
    type: 'variable' as const,
    detail: v.type,
    info: `${v.category} · ${v.description}`,
  }));

  const keywordCompletions = DSL_KEYWORDS.map((kw) => ({
    label: kw,
    type: 'keyword' as const,
  }));

  const all = [...fnCompletions, ...varCompletions, ...keywordCompletions];

  return (context: CompletionContext): CompletionResult | null => {
    const numbered = context.matchBefore(/\b(FINANCE|DYNAINFO)\s*\(\s*\d*/i);
    if (numbered) {
      const [name, input = ''] = numbered.text.split('(');
      const fn = functions.find(f => f.name === name.trim().toUpperCase());
      if (!suggestNumbers(backtest, fn)) return null;
      const choices = numberedOptions(name.trim(), functions);
      if (choices.length > 0) {
        const lineEnd = context.state.doc.lineAt(context.pos).to;
        const suffix = context.state.sliceDoc(context.pos, lineEnd).match(/^\d*/)?.[0] ?? '';
        return {
          from: context.pos - input.trimStart().length,
          to: context.pos + suffix.length,
          options: choices.map(({ code, description }) => ({ label: code, detail: description, type: 'constant' })),
          validFor: /^\d*$/,
        };
      }
    }
    const word = context.matchBefore(/[A-Za-z_][A-Za-z0-9_]*/);
    if (!word && !context.explicit) return null;

    const from = word?.from ?? context.pos;
    const before = context.state.sliceDoc(0, from);
    const locals = new Set(
      [...before.replace(/\{[^}]*\}|\/\/[^\n]*/g, '').matchAll(/(?:^|[;\n])\s*([A-Za-z_][A-Za-z0-9_]*)\s*:=/g)]
        .map((match) => match[1]),
    );
    const builtinNames = new Set(all.map((item) => item.label.toUpperCase()));
    const localCompletions = [...locals]
      .filter((name) => !builtinNames.has(name.toUpperCase()))
      .map((name) => ({ label: name, type: 'variable', detail: '局部变量' }));
    const suffix = context.state.sliceDoc(context.pos, context.state.doc.lineAt(context.pos).to);
    const trailingIdentifier = word ? suffix.match(/^[A-Za-z0-9_]*/)?.[0].length ?? 0 : 0;
    return {
      from,
      to: context.pos + trailingIdentifier,
      options: [...all, ...localCompletions],
      validFor: /^[A-Za-z_][A-Za-z0-9_]*$/,
    };
  };
}

export function buildCompletionExtension(functions: FunctionDefinition[], backtest = false): Extension[] {
  const byName = new Map(functions.map(fn => [fn.name.toUpperCase(), fn]));
  return [
    hoverTooltip((view, pos, side) => {
      const node = syntaxTree(view.state).resolveInner(pos, side);
      if (node.name !== 'typeName') return null;
      const fn = byName.get(view.state.sliceDoc(node.from, node.to).toUpperCase());
      if (!fn) return null;
      return {
        pos: node.from, end: node.to, above: true,
        create() {
          const dom = document.createElement('div');
          dom.className = 'cm-function-help';
          dom.textContent = `${signature(fn)} → ${fn.return_type}\n${functionInfo(fn)}`;
          return { dom };
        },
      };
    }),
    autocompletion({
      override: [buildCompletionSource(backtest ? backtestFunctions(functions) : functions, backtest)],
      activateOnTyping: true,
      interactionDelay: 0,
      closeOnBlur: true,
      maxRenderedOptions: 30,
      // Default is true; keep cursor in the editor while typing filters
      // the list (so "cl" highlights CLOSE without a manual selection).
      aboveCursor: false,
    }),
    // Tab and Enter both confirm the highlighted completion. acceptCompletion
    // returns false when no tooltip is open, so Enter falls through to a
    // normal newline and Tab falls through to default tab behavior.
    Prec.highest(keymap.of([
      { key: 'Tab', run: (view) => nextSnippetField(view) || acceptCompletion(view) },
      { key: 'Shift-Tab', run: prevSnippetField },
      { key: 'Enter', run: acceptCompletion },
      { key: 'Escape', run: closeCompletion, stopPropagation: true },
    ])),
  ];
}
