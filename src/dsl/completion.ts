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
import { keymap } from '@codemirror/view';
import { Prec, type Extension } from '@codemirror/state';
import { sortCategorizedItems } from '@/dsl/categories';
import { DSL_KEYWORDS, catalogueVariables } from './language';
import type { FunctionDefinition } from '@/api/formula';
import { numberedOptions } from './numberedFunctions';

// Shared completion source: functions (from live API), built-in variables,
// keywords (AND/OR/NOT/TRUE/FALSE), and local assignments. The
// function/variable lists are injected so the editor stays in sync with
// whatever the backend reports without re-fetching on every keystroke.
export function buildCompletionSource(
  functions: FunctionDefinition[],
) {
  const fnCompletions = sortCategorizedItems(functions).map((fn) => {
    const signature = `${fn.name}(${fn.params.map((p) => p.name).join(', ')})`;
    const choices = numberedOptions(fn.name, functions);
    const snippet = choices.length > 0
      ? fn.name + '(${1:' + choices[0].code + '})'
      : fn.params.length > 0
        ? `${fn.name}(${fn.params.map((p, index) => `\${${index + 1}:${p.name}}`).join(', ')})`
        : `${fn.name}()`;
    return snippetCompletion(snippet, {
      label: fn.name,
      type: 'function' as const,
      detail: `${fn.return_type} · ${signature}`,
      info: [
        fn.description,
        ...fn.params.map((p) => `${p.name} · ${p.param_type}`),
        fn.data_dependencies.length ? `数据依赖 · ${fn.data_dependencies.join('、')}` : '',
      ].filter(Boolean).join('\n'),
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

export function buildCompletionExtension(functions: FunctionDefinition[]): Extension[] {
  return [
    autocompletion({
      override: [buildCompletionSource(functions)],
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
