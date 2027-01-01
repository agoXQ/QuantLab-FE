import axios, { type AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { useTokenStore } from '@/store/auth';

// The gateway returns { code, message, data, meta, request_id };
// code === 0 means success. The interceptor unwraps data so callers
// receive the payload directly, and surfaces a typed ApiError otherwise.
export interface ApiEnvelope<T> {
  reason?: string;
  code: number;
  message: string;
  data: T;
  meta?: { next_cursor?: string; has_more?: boolean };
  request_id?: string;
}

export class ApiError extends Error {
  transportCode?: string;
  reason?: string;
  code: number;
  requestId?: string;
  status: number;
  constructor(code: number, message: string, status: number, requestId?: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.requestId = requestId;
  }
}

export const apiClient = axios.create({
  baseURL: '/api/v1',
  timeout: 60000,
});

const refreshClient = axios.create({
  baseURL: '/api/v1',
  timeout: 60000,
});

type RetryConfig = InternalAxiosRequestConfig & { _retry?: boolean };

let refreshPromise: Promise<string | null> | null = null;

// randomUUID requires a secure context; getRandomValues also works when the
// initial deployment is accessed over HTTP by its public IP.
function newRequestId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),
    (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Attach access token + request id.
apiClient.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  if (config.signal?.aborted) throw new axios.CanceledError();
  let token = useTokenStore.getState().accessToken;
  // Public endpoints may accept an expired token anonymously without returning 401.
  // Renew before dispatch so reopening the app also restores authenticated requests.
  if (token && tokenExpired(token) && !isAuthRequest(config.url)) {
    const renewed = await refreshAccessToken();
    if (config.signal?.aborted) throw new axios.CanceledError();
    token = renewed ?? useTokenStore.getState().accessToken;
  }
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  if (!config.headers['X-Request-Id']) {
    config.headers['X-Request-Id'] = newRequestId();
  }
  return config;
});

// Unwrap envelope; reject on non-zero code.
// The gateway returns list collections under `items`, and emits `null`
// (not `[]`) when a collection is empty. Normalizing here keeps every
// caller from having to guard `.items.length` against null.
function normalizeData<T>(data: T): T {
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>;
    if ('items' in obj && obj.items == null) obj.items = [];
  }
  return data;
}

apiClient.interceptors.response.use(
  (resp) => {
    const env = resp.data as ApiEnvelope<unknown>;
    if (env && typeof env.code === 'number') {
      if (env.code === 0) {
        return { ...resp, data: normalizeData(env.data), meta: env.meta };
      }
      throw Object.assign(new ApiError(env.code, env.message, resp.status, env.request_id), {reason:env.reason});
    }
    return resp;
  },
  async (err: AxiosError<ApiEnvelope<unknown>>) => {
    const config = err.config as RetryConfig | undefined;
    if (err.response?.status === 401 && config && !config.signal?.aborted && !config._retry && !isAuthRequest(config.url)) {
      config._retry = true;
      const token = await refreshAccessToken();
      if (token && !config.signal?.aborted) {
        config.headers.Authorization = `Bearer ${token}`;
        return apiClient.request(config);
      }
    }
    return Promise.reject(toApiError(err));
  },
);

function isAuthRequest(url?: string) {
  return !!url && (url.includes('/users/login') || url.includes('/users/register') || url.includes('/users/token/refresh'));
}

function tokenExpired(token: string) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(payload));
    return typeof exp === 'number' && exp * 1000 <= Date.now();
  } catch {
    return false; // The server validates token authenticity.
  }
}

interface RefreshData {
  user_id?: number;
  user?: { id?: number };
  access_token: string;
  refresh_token: string;
}

async function refreshAccessToken() {
  const { refreshToken, userId } = useTokenStore.getState();
  if (!refreshToken) {
    useTokenStore.getState().logout();
    return null;
  }
  const stillCurrent = () => useTokenStore.getState().refreshToken === refreshToken;
  refreshPromise ??= refreshClient
    .post<ApiEnvelope<RefreshData>>('/users/token/refresh', { refresh_token: refreshToken })
    .then((resp: AxiosResponse<ApiEnvelope<RefreshData>>) => {
      const env = resp.data;
      if (env.code !== 0) throw new ApiError(env.code, env.message, resp.status);
      const data = env.data;
      const id = data.user_id ?? data.user?.id ?? userId;
      if (!data.access_token || !data.refresh_token || !id) throw new Error('Invalid refresh response');
      // A late response must never sign the user back in after logout/account change.
      if (!stillCurrent()) return null;
      useTokenStore.getState().login({ access_token: data.access_token, refresh_token: data.refresh_token, user_id: id });
      return data.access_token;
    })
    .catch((error: unknown) => {
      const status = axios.isAxiosError(error) ? error.response?.status : error instanceof ApiError ? error.status : 0;
      const code = error instanceof ApiError ? error.code : axios.isAxiosError(error) ? error.response?.data?.code : 0;
      if (stillCurrent() && (status === 401 || status === 403 || [30011, 30012].includes(code))) {
        useTokenStore.getState().logout();
      }
      // Offline, timeout and service failures are retryable: keep saved credentials.
      return null;
    })
    .finally(() => { refreshPromise = null; });
  return refreshPromise;
}

function toApiError(err: AxiosError<ApiEnvelope<unknown>>) {
  const env = err.response?.data;
  if (env && typeof env.code === 'number') {
    return Object.assign(new ApiError(env.code, env.message, err.response?.status ?? 0, env.request_id), { reason: env.reason });
  }
  if (env && typeof env === 'object') {
    const obj = env as unknown as Record<string, unknown>;
    const message = typeof obj.error === 'string'
      ? obj.error
      : typeof obj.message === 'string'
        ? obj.message
        : err.message;
    return Object.assign(new ApiError(err.response?.status ?? 0, message, err.response?.status ?? 0), {
      reason: typeof obj.reason === 'string' ? obj.reason : undefined,
    });
  }
  return Object.assign(new ApiError(err.response?.status ?? 0, err.message, err.response?.status ?? 0), { transportCode: err.code });
}
