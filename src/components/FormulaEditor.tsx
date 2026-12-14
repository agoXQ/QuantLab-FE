import { useMemo, useRef, useCallback, useEffect, useLayoutEffect, useState } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { closeCompletion } from '@codemirror/autocomplete';
import { EditorView } from '@codemirror/view';
import { lintGutter, setDiagnostics, type Diagnostic } from '@codemirror/lint';
import { Typography } from 'antd';
import { dslExtensions } from '@/dsl/language';
import { buildCompletionExtension } from '@/dsl/completion';
import { formulaApi, type FunctionDefinition } from '@/api/formula';
import { useFormulaCatalogue } from '@/hooks/useFormulaCatalogue';
import { TDX_DAILY_PROFILE, resolveFormulaProfile, type FormulaProfile } from '@/dsl/profile';

const noFunctions: FunctionDefinition[] = [];
const diagnosticsGutter = lintGutter();
const editorSetup = {
  lineNumbers: true,
  highlightActiveLine: true,
  highlightActiveLineGutter: true,
  foldGutter: false,
  autocompletion: false,
  bracketMatching: true,
  closeBrackets: true,
  indentOnInput: true,
};

interface Props {
  value: string;
  profile?: FormulaProfile;
  onChange: (value: string) => void;
  placeholder?: string;
  height?: string;
  /** Disable live validation (e.g. while the formula is intentionally partial). */
  validate?: boolean;
  onDiagnostic?: (text: string, problem: string) => void;
}

function diagnosticRange(text: string, message: string) {
  const match = message.match(/pos:(\d+)/);
  if (!match) return { from: 0, to: text.length };
  // Lexer positions are UTF-8 byte offsets. CodeMirror uses UTF-16 positions.
  const bytes = new TextEncoder().encode(text);
  const from = new TextDecoder().decode(bytes.subarray(0, Number(match[1]))).length;
  const size = (text.codePointAt(from) ?? 0) > 0xffff ? 2 : 1;
  return { from, to: Math.min(from + size, text.length) };
}

export default function FormulaEditor({
  value,
  profile = TDX_DAILY_PROFILE,
  onChange,
  placeholder,
  height = '120px',
  validate = true,
  onDiagnostic,
}: Props) {
  const editorRef = useRef<ReactCodeMirrorRef>(null);
  const report = useRef(onDiagnostic);
  useLayoutEffect(() => {
    report.current = onDiagnostic;
  }, [onDiagnostic]);
  const onChangeRef = useRef(onChange);
  useLayoutEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);
  const handleChange = useCallback((text: string) => onChangeRef.current(text), []);

  const catalogue = useFormulaCatalogue(profile);
  const functions = catalogue.isSuccess ? catalogue.data : noFunctions;
  const [notice, setNotice] = useState<{
    profile: FormulaProfile;
    value: string;
    message: string;
    severity: Diagnostic['severity'];
  }>();
  const extensions = useMemo(
    () => [
      ...dslExtensions,
      ...buildCompletionExtension(functions),
      EditorView.lineWrapping,
      EditorView.domEventHandlers({
        blur: (_, view) => {
          closeCompletion(view);
        },
      }),
      ...(validate ? [diagnosticsGutter] : []),
    ],
    [functions, validate],
  );

  useLayoutEffect(() => {
    const view = editorRef.current?.view;
    if (view) closeCompletion(view);
  }, [profile]);

  useEffect(() => {
    const view = editorRef.current?.view;
    if (!view) return;
    view.dispatch(setDiagnostics(view.state, []));
    setNotice(undefined);
    if (!validate || !value.trim()) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      let issue: Pick<Diagnostic, 'message' | 'severity'> | undefined;
      try {
        const result = await formulaApi.validate(value, profile, controller.signal);
        if (resolveFormulaProfile(result.formula_profile) !== profile) {
          issue = { message: '后端校验口径与当前选择不一致', severity: 'warning' };
        } else if (!result.valid) {
          issue = { message: result.error || '公式未通过后端校验', severity: 'error' };
        }
      } catch {
        issue = { message: '公式校验暂不可用', severity: 'warning' };
      }
      if (controller.signal.aborted || view.state.doc.toString() !== value) return;
      report.current?.(value, issue?.message ?? '');
      if (!issue) return;
      view.dispatch(setDiagnostics(view.state, [{ ...diagnosticRange(value, issue.message), ...issue }]));
      setNotice({ value, profile, ...issue });
    }, 600);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [profile, validate, value]);

  return (
    <>
      <CodeMirror
        ref={editorRef}
        value={value}
        onChange={handleChange}
        extensions={extensions}
        placeholder={placeholder}
        height={height}
        theme="none"
        basicSetup={editorSetup}
        style={{ border: '1px solid #21262d', borderRadius: 6, overflow: 'hidden' }}
      />
      {validate && notice?.profile === profile && notice.value === value && (
        <Typography.Text
          role="status"
          type={notice.severity === 'error' ? 'danger' : 'warning'}
          style={{ fontSize: 12 }}
        >
          {notice.message}
        </Typography.Text>
      )}
    </>
  );
}
