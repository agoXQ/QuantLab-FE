import { apiClient } from './client';

export interface Quote {
  code: string;
  name: string;
  close: number | null;
  pct_chg: number | null;
  amount: number | null;
  pre_close?: number | null;
  turnover_rate?: number | null;
  pe_ttm?: number | null;
  pb?: number | null;
  ps_ttm?: number | null;
  dv_ratio?: number | null;
  market_cap?: number | null;
  float_market_cap?: number | null;
  net_amount?: number | null;
  net_amount_rate?: number | null;
  inner_volume?: number | null;
  outer_volume?: number | null;
}

export interface HistoryPoint {
  pre_close?: number | null;
  trade_date: string;
  code: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  pct_chg: number | null;
  volume: number | null;
  amount: number | null;
  shares: number | null;
  nav: number | null;
}

export interface SectorQuote extends Quote {
  category: string | null;
  up_count: number | null;
  down_count: number | null;
}

export interface ETFQuote extends Quote {
  index_code: string | null;
  index_name: string | null;
  shares: number | null;
  size: number | null;
  shares_change: number | null;
  nav: number | null;
}

export interface Result<T> {
  date: string | null;
  source: string;
  updated_at?: string | null;
  status?: string;
  items: T[];
}

export interface Overview {
  date: string | null;
  updated_at: string | null;
  status: string;
  previous_date: string | null;
  amount_change_pct: number | null;
  breadth: {
    stock_count: number;
    up_count: number;
    down_count: number;
    flat_count: number;
    unclassified_count: number;
    amount_yuan: number | null;
  } | null;
  indices: Pick<Quote, 'code' | 'close' | 'pct_chg'>[];
  active: Quote[];
}

export interface SectorDetail {
  date: string | null;
  sector: SectorQuote | null;
  member_status: string;
  members: Quote[];
  history: Pick<HistoryPoint, 'trade_date' | 'close' | 'pct_chg'>[];
}

export interface FundRank {
  code: string;
  name: string;
  pct_chg: number | null;
  net_amount: number;
  net_amount_rate: number | null;
}

export interface FundRankingRequest {
  date: string;
  category: 'industry' | 'concept' | 'region' | 'stock';
  direction: 'inflow' | 'outflow';
  page: number;
}

export interface FundRankingPage extends FundRankingRequest {
  page_size: number;
  total: number;
  status: string;
  updated_at: string | null;
  items: FundRank[];
}

export interface FundGroup {
  scope: 'moneyflow_ind_dc' | 'moneyflow_dc';
  category: string;
  status: string;
  inflow: FundRank[];
  outflow: FundRank[];
}

export interface FundDashboard {
  date: string | null;
  source: string;
  status: string;
  updated_at: string | null;
  market: {
    net_amount: number;
    net_amount_rate: number | null;
    super_large_net: number | null;
    large_net: number | null;
    medium_net: number | null;
    small_net: number | null;
  } | null;
  trend: { trade_date: string; net_amount: number | null }[];
  groups: FundGroup[];
}

export type StockPeriod = 'day' | 'week' | 'month';
export type StockAdjustment = 'none' | 'pre' | 'post';

export interface SeriesSelection {
  period: StockPeriod;
  adjustment: StockAdjustment;
}

export interface StockSeriesCursor {
  before: string;
  version: string;
  effective_to: string;
  anchor_date: string;
}

export interface StockSeriesPoint {
  period_start: string;
  first_date: string;
  trade_date: string;
  completion: 'closed' | 'open' | 'unknown';
  open: number;
  high: number;
  low: number;
  close: number;
  raw_close: number;
  pre_close: number | null;
  pct_chg: number | null;
  amplitude: number | null;
  volume: number | null;
  amount: number | null;
}

export interface StockSeries extends SeriesSelection {
  code: string;
  source: 'daoshare';
  version: string;
  effective_to: string;
  anchor_date: string | null;
  next_before: string | null;
  items: StockSeriesPoint[];
}

type SeriesParams = SeriesSelection & { to?: string; limit?: number } & (StockSeriesCursor | { before?: never });

export interface IntradaySessions {
  code: string;
  as_of: string;
  server_time: string;
  days: { date: string; suspended: boolean }[];
}

export interface IntradayPoint {
  time: string;
  price: number;
  volume: number;
  amount: number;
}

export interface StockIntraday {
  code: string;
  date: string;
  pre_close: number | null;
  items: IntradayPoint[];
}

export type PredictionDirection = 'up' | 'down';

export type DailyPoll = {
  code:string;name:string;vote_date:string;
  poll:{server_time:string;closes_at:string;state:'open'|'closed';mine:PredictionDirection|null;up_tenths:number|null;down_tenths:number|null};
  share_state?: 'published'|'removed'|'none';content_id?:number;
};
export type PredictionItem=DailyPoll & {content_id:number;available:true;author_direction:PredictionDirection;reason:string};
export type PredictionRow=PredictionItem|{content_id:number;available:false};

const api = <T>(path: string, params?: object, signal?: AbortSignal) =>
  apiClient.get<T>(`/markets/${path}`, { params, signal }).then((response) => response.data);

export const marketDashboardApi = {
  funds: (date?: string) => api<FundDashboard>('funds', { date }),
  fundRankings: async (params: FundRankingRequest) => {
    const result = await api<FundRankingPage>('funds/rankings', params);
    const remaining = result.total - (params.page - 1) * result.page_size;
    const expectedRows = Math.max(0, Math.min(result.page_size, remaining));
    if (result.date !== params.date || result.category !== params.category ||
        result.direction !== params.direction || result.page !== params.page ||
        result.page_size !== 10 || !Number.isSafeInteger(result.total) || result.total < 0 ||
        !Array.isArray(result.items) || result.items.length !== expectedRows) {
      throw new Error('资金排行数据与请求不符');
    }
    return result;
  },
  turnover: (date: string | undefined, page: number) =>
    api<Result<Quote> & { total: number; page_size: number }>('turnover', { date, page }),
  overview: (date?: string) => api<Overview>('overview', { date }),
  quotes: (codes: string[], date?: string) => api<Result<Quote>>('quotes', { codes: codes.join(','), date }),
  series: (code: string, params: SeriesParams, signal?: AbortSignal) =>
    api<StockSeries>(`quotes/${encodeURIComponent(code)}/series`, params, signal),
  intradaySessions: (code: string, to?: string, signal?: AbortSignal) =>
    api<IntradaySessions>(`quotes/${encodeURIComponent(code)}/intraday-sessions`, { to }, signal),
  intraday: (code: string, date: string, signal?: AbortSignal) =>
    api<StockIntraday>(`quotes/${encodeURIComponent(code)}/intraday`, { date }, signal),
  quote: (code: string, date?: string, signal?: AbortSignal) =>
    api<Result<Quote>>(`quotes/${encodeURIComponent(code)}`, { date }, signal),
  sectors: (date?: string) => api<Result<SectorQuote>>('sectors', { date }),
  sector: (code: string, date?: string) => api<SectorDetail>(`sectors/${encodeURIComponent(code)}`, { date }),
  etfs: (date?: string, indexCode?: string) => api<Result<ETFQuote> & {
    indices: { code: string; name: string }[];
    shares_status: string;
  }>('etfs', { date, index_code: indexCode }),
  history: (code: string, to?: string, limit?: number, etf = false, chart = false, signal?: AbortSignal) =>
    api<Pick<Result<HistoryPoint>, 'items' | 'source'> & { chart_ready?: boolean;version?:string; instrument: { code: string; name: string; index_name: string | null } | null }>(
      `${etf ? 'etfs' : 'quotes'}/${encodeURIComponent(code)}/history`, { to, limit, ...(chart ? { chart } : {}) }, signal,
    ),
};

const predictionPath = (code: string) => `quotes/${encodeURIComponent(code)}/prediction`;

export const stockPredictionApi = {
  polls:(ids:number[],signal:AbortSignal)=>apiClient.get<{items:PredictionRow[]}>('/community/prediction-polls',{params:{ids:ids.join(',')},signal}).then(r=>r.data.items),
  poll: (code: string,signal:AbortSignal) => api<DailyPoll>(`${predictionPath(code)}/daily-poll`,undefined,signal),
  vote: (code:string,date:string,direction:PredictionDirection,signal:AbortSignal,id?:number) =>
    apiClient.post<DailyPoll>(id?`/community/contents/${id}/vote`:`/markets/${predictionPath(code)}/daily-poll`, { direction,vote_date:date },{signal}).then((response) => response.data),
  share: (code: string, voteDate: string, reason: string, signal?:AbortSignal) =>
    apiClient.post<{ content_id: number }>(`/markets/${predictionPath(code)}/share`, {
      vote_date: voteDate, reason,
    },{signal}).then((response) => response.data),
  legacySnapshot: (id: number) => api<{ status: string; code: string; as_of: string }>(`predictions/${id}`),
};
