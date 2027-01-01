import { ApiError, apiClient } from './client';
import { sortCategorizedItems } from '@/dsl/categories';
import { TDX_DAILY_PROFILE, resolveFormulaProfile, type FormulaProfile } from '@/dsl/profile';
import type { RuleType } from '@/dsl/ruleTypes';

export interface FunctionParam {
  name: string;
  param_type: string;
}

export interface FunctionDefinition {
  supports_backtest?: boolean;
  backtest_hint?: string;
  name: string;
  category: string;
  return_type: string;
  description: string;
  params: FunctionParam[];
  data_dependencies: string[];
}

export interface FormulaExample {
  id: string;
  title: string;
  category: string;
  rule_type: RuleType;
  return_type: string;
  expression: string;
  description: string;
  tags: string[];
}

export interface FormulaExplainFunction {
  name: string;
  category: string;
  return_type: string;
  description: string;
  params: FunctionParam[];
}

export interface FormulaExplainTimeframe {
  function: string;
  timeframe: string;
  expression: string;
}

export interface FormulaExplainAssignment {
  name: string;
  expression: string;
}

export interface FormulaExplainResult {
  formula_profile?: FormulaProfile | '';
  formula_hash: string;
  valid: boolean;
  error_code?: number;
  error?: string;
  plan_type?: string;
  summary?: string;
  variables?: string[];
  functions?: FormulaExplainFunction[];
  timeframes?: FormulaExplainTimeframe[];
  assignments?: FormulaExplainAssignment[];
}

interface FunctionParamDTO {
  name: string;
  param_type?: string;
  arg_type?: string;
}

interface FunctionDefinitionDTO {
  supports_backtest?: boolean;
  backtest_hint?: string;
  name: string;
  category: string;
  return_type: string;
  description: string;
  params?: FunctionParamDTO[];
  data_dependencies?: string[];
  args?: FunctionParamDTO[];
}

export interface ValidationResult {
  formula_profile?: FormulaProfile | '';
  valid: boolean;
  error_code?: number;
  error?: string;
}

export interface EvaluateRankingItem {
  stock_code: string;
  score: number;
}

export interface EvaluateValueItem {
  stock_code: string;
  value: number | null;
}

export interface FormulaDataDiagnostics {
  history_insufficient?: string[];
  string_conversion_failed?: string[];
}

export interface EvaluateResult extends FormulaDataDiagnostics {
  formula_profile?: FormulaProfile | '';
  formula_hash: string;
  plan_type: string; // FILTER | SIGNAL | SORT | VALUE
  selection?: string[];
  ranking?: EvaluateRankingItem[];
  values?: EvaluateValueItem[];
  string_values?: { stock_code: string; value: string | null }[];
}

export interface ScreenUniverseFilter {
  market?: string;
  exchange?: string;
  industry?: string;
  asset_type?: string;
  status?: string;
  stock_codes?: string[];
}

export interface ScreenItem {
  stock_code: string;
  stock_name: string;
  exchange: string;
  industry: string;
  score?: number;
  selected: boolean;
}

export interface ScreenResult extends FormulaDataDiagnostics {
  formula_profile?: FormulaProfile | '';
  formula_hash: string;
  plan_type: string;
  data_version: string;
  universe_size: number;
  items: ScreenItem[];
}

export interface SavedFormula {
  validation_error?: string;
  formula_profile?: FormulaProfile | '';
  id: string;
  owner_id?: number;
  name: string;
  rule_type: RuleType;
  expression: string;
  description: string;
  visibility: number;
  created_at: number;
  updated_at: number;
}

interface SavedFormulaDTO {
  validation_error?: string;
  formula_profile?: FormulaProfile | '';
  id: number | string;
  owner_id?: number;
  name: string;
  rule_type: RuleType;
  expression: string;
  description?: string;
  visibility?: number;
  created_at: string | number;
  updated_at: string | number;
}

function toMillis(value: string | number): number {
  if (typeof value === 'number') return value > 10_000_000_000 ? value : value * 1000;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function normalizeSavedFormula(f: SavedFormulaDTO): SavedFormula {
  return {
    id: String(f.id),
    validation_error: f.validation_error,
    formula_profile: resolveFormulaProfile(f.formula_profile),
    owner_id: f.owner_id,
    name: f.name,
    rule_type: f.rule_type,
    expression: f.expression,
    description: f.description ?? '',
    visibility: f.visibility ?? 1,
    created_at: toMillis(f.created_at),
    updated_at: toMillis(f.updated_at),
  };
}

function normalizeFunction(fn: FunctionDefinitionDTO): FunctionDefinition {
  const params = fn.params ?? fn.args ?? [];
  return {
    name: fn.name,
    supports_backtest: fn.supports_backtest,
    backtest_hint: fn.backtest_hint,
    category: fn.category,
    return_type: fn.return_type,
    description: fn.description,
    data_dependencies: fn.data_dependencies ?? [],
    params: params.map((p) => ({
      name: p.name,
      param_type: p.param_type ?? p.arg_type ?? 'Any',
    })),
  };
}

interface FormulaCatalogueDTO {
  formula_profile?: FormulaProfile | '';
  items?: FunctionDefinitionDTO[];
  functions?: FunctionDefinitionDTO[];
}

function checkCatalogueProfile(profile: FormulaProfile, actual: FormulaCatalogueDTO['formula_profile']) {
  if (resolveFormulaProfile(actual) !== profile) {
    throw new Error('后端函数目录的口径与当前选择不一致');
  }
}

// Formula Engine surface, mounted under /api/v1/formulas (plural) by the
// gateway. ListFunctions powers autocomplete; Validate powers live lint.
export const formulaApi = {
  getCatalogue: (profile: FormulaProfile, signal?: AbortSignal) =>
    apiClient
      .get<FormulaCatalogueDTO>('/formulas/functions', { params: { formula_profile: profile }, signal })
      .then(({ data }) => {
        checkCatalogueProfile(profile, data.formula_profile);
        return {
          functions: sortCategorizedItems((data.items ?? data.functions ?? []).map(normalizeFunction)),
          profileConfirmed: data.formula_profile === profile,
        };
      }),
  getFunction: (name: string, profile: FormulaProfile = TDX_DAILY_PROFILE) =>
    apiClient
      .get<{ function: FunctionDefinitionDTO; formula_profile?: FormulaProfile | '' }>(
        `/formulas/functions/${encodeURIComponent(name)}`, { params: { formula_profile: profile } },
      )
      .then(({ data }) => {
        checkCatalogueProfile(profile, data.formula_profile);
        return normalizeFunction(data.function);
      }),
  listExamples: () =>
    apiClient
      .get<{ items?: FormulaExample[]; examples?: FormulaExample[] }>('/formulas/examples')
      .then((r) => r.data.items ?? r.data.examples ?? []),
  validate: (formula: string, profile: FormulaProfile = TDX_DAILY_PROFILE, signal?: AbortSignal) =>
    apiClient
      .post<ValidationResult>('/formulas/validate', { formula, formula_profile: profile }, { signal })
      .then((r) => r.data),
  compile: (formula: string, profile: FormulaProfile = TDX_DAILY_PROFILE) =>
    apiClient
      .post<{ ast_json: string; plan_json: string; valid: boolean; error_code?: number; error?: string }>(
        '/formulas/compile',
        { formula, formula_profile: profile },
      )
      .then((r) => r.data),
  explain: (formula: string, profile: FormulaProfile = TDX_DAILY_PROFILE) =>
    apiClient
      .post<FormulaExplainResult>('/formulas/explain', { formula, formula_profile: profile })
      .then((r) => r.data),
  evaluate: (data: {
    formula: string;
    formula_profile?: FormulaProfile;
    universe: string[];
    as_of_date?: string;
    lookback_bars?: number;
    data_version?: string;
  }) =>
    apiClient
      .post<EvaluateResult>('/formulas/evaluate', data)
      .then((r) => r.data),
  screen: (data: {
    community_source?: {content_id:number;revision:string};
    formula: string;
    formula_profile?: FormulaProfile;
    as_of_date?: string;
    lookback_bars?: number;
    universe_filter?: ScreenUniverseFilter;
    limit?: number;
  }) =>
    apiClient
      .post<ScreenResult>('/formulas/screen', data)
      .then((r) => r.data)
      .catch((e) => {
        if (e instanceof ApiError && e.status === 404) {
          throw new ApiError(404, '公式选股接口未部署，请重启 gateway 和 formula 服务后重试', 404);
        }
        throw e;
      }),
  pageSaved: (params:{rule_type?:RuleType;scope:'mine'|'public';limit:number;offset:number;q:string},signal?:AbortSignal) =>
    apiClient.get<{ items: SavedFormulaDTO[]; total:number }>('/formulas/library', { params, signal })
      .then(({data})=>({items:(data.items??[]).map(normalizeSavedFormula),total:data.total})),
  async listMine(rule_type?: RuleType) {
    const items: SavedFormula[] = [];
    for (;;) {
      const page = await formulaApi.pageSaved({ scope:'mine',rule_type,limit:200,offset:items.length,q:'' });
      items.push(...page.items);
      if (page.items.length < 200 || items.length >= page.total || !page.total) return items;
    }
  },
  listSaved: (params?: { rule_type?: RuleType; scope?: 'mine' | 'public'; limit?: number; offset?: number }) =>
    apiClient
      .get<{ items: SavedFormulaDTO[] }>('/formulas/library', { params })
      .then((r) => (r.data.items ?? []).map(normalizeSavedFormula)),
  createSaved: (data: { name: string; rule_type: RuleType; expression: string; description?: string; formula_profile?: FormulaProfile }) =>
    apiClient
      .post<{ formula: SavedFormulaDTO }>('/formulas/library', data)
      .then((r) => normalizeSavedFormula(r.data.formula)),
  updateSaved: (id: string, data: { name: string; rule_type: RuleType; expression: string; description?: string; formula_profile?: FormulaProfile }) =>
    apiClient
      .put<{ formula: SavedFormulaDTO }>(`/formulas/library/${id}`, data)
      .then((r) => normalizeSavedFormula(r.data.formula)),
  publishSaved: (id: string) =>
    apiClient
      .post<{ formula: SavedFormulaDTO }>(`/formulas/library/${id}/publish`)
      .then((r) => normalizeSavedFormula(r.data.formula)),
  deleteSaved: (id: string) => apiClient.delete(`/formulas/library/${id}`).then((r) => r.data),
};
