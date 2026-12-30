import type { HealthResponse, OverviewResponse, PodkopResponse, Source, ZapretResponse } from '../types/api';

export type ApiErrorKind = 'unauthorized' | 'network' | 'timeout' | 'server' | 'parse';

export class ApiError extends Error {
  kind: ApiErrorKind;
  status?: number;
  code?: string;

  constructor(kind: ApiErrorKind, message: string, status?: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.code = code;
  }
}

export interface Endpoint {
  source: Source;
  baseUrl: string;
}

export interface FetchResult<T> {
  data: T;
  latencyMs: number;
}

export function normalizeBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

export function isValidBaseUrl(value: string): boolean {
  return /^https?:\/\/[^\s/]+/i.test(value.trim());
}

async function apiGet<T>(baseUrl: string, path: string, token: string, timeoutMs: number): Promise<FetchResult<T>> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();

  try {
    const response = await fetch(`${normalizeBaseUrl(baseUrl)}${path}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      signal: controller.signal,
    });

    if (response.status === 401) {
      throw new ApiError('unauthorized', 'Неверный API-токен', 401);
    }
    if (!response.ok) {
      throw new ApiError('server', `Сервер ответил HTTP ${response.status}`, response.status);
    }

    let data: T;
    try {
      data = (await response.json()) as T;
    } catch {
      throw new ApiError('parse', 'API вернул некорректный JSON');
    }

    return { data, latencyMs: Date.now() - started };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ApiError('timeout', 'Превышено время ожидания');
    }
    throw new ApiError('network', 'Нет соединения с роутером');
  } finally {
    clearTimeout(timeout);
  }
}

export function fetchHealth(baseUrl: string, token: string, timeoutMs = 2500): Promise<FetchResult<HealthResponse>> {
  return apiGet<HealthResponse>(baseUrl, '/api/health', token, timeoutMs);
}

export function fetchOverview(baseUrl: string, token: string, timeoutMs = 5000): Promise<FetchResult<OverviewResponse>> {
  return apiGet<OverviewResponse>(baseUrl, '/api/overview', token, timeoutMs);
}

export function fetchPodkop(baseUrl: string, token: string, timeoutMs = 8000): Promise<FetchResult<PodkopResponse>> {
  return apiGet<PodkopResponse>(baseUrl, '/api/podkop', token, timeoutMs);
}

/**
 * Запускает URL-test по всем outbound'ам Podkop через Clash API.
 * Может занять несколько секунд: сервер последовательно проверяет узлы.
 */
export function pingPodkop(baseUrl: string, token: string, timeoutMs = 20000): Promise<FetchResult<PodkopResponse>> {
  return apiGet<PodkopResponse>(baseUrl, '/api/podkop/ping', token, timeoutMs);
}

export function fetchZapret(baseUrl: string, token: string, timeoutMs = 8000): Promise<FetchResult<ZapretResponse>> {
  return apiGet<ZapretResponse>(baseUrl, '/api/zapret', token, timeoutMs);
}

/**
 * Проверяет LAN, затем VPN. 401 не маскируется: неверный токен одинаков для
 * обоих маршрутов, поэтому пробовать VPN бессмысленно.
 */
export async function probeEndpoints(endpoints: Endpoint[], token: string): Promise<Endpoint> {
  let lastError: unknown;

  for (const endpoint of endpoints) {
    try {
      await fetchHealth(endpoint.baseUrl, token, endpoint.source === 'lan' ? 1800 : 3000);
      return endpoint;
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'unauthorized') throw error;
      lastError = error;
    }
  }

  if (lastError instanceof ApiError) throw lastError;
  throw new ApiError('network', 'Нет соединения с роутером');
}

export type ActionName =
  | 'client_kick'
  | 'wan_reconnect'
  | 'service_restart'
  | 'wifi_radio_restart'
  | 'reboot'
  | 'podkop_update'
  | 'podkop_select'
  | 'zapret_apply'
  | 'zapret_restore';

export interface ActionRequestResult {
  ok: boolean;
  action: ActionName;
  target?: string;
  arg?: string;
  requires_code: boolean;
  request_id?: string;
  expires_in?: number;
  attempts?: number;
  executed?: boolean;
}

export interface ActionConfirmResult {
  ok: boolean;
  action?: ActionName;
  target?: string;
  arg?: string;
  accepted?: boolean;
  executed?: boolean;
}

async function actionPost<T>(
  baseUrl: string,
  path: string,
  headers: Record<string, string>,
  timeoutMs = 22000,
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${normalizeBaseUrl(baseUrl)}${path}`, {
      method: 'POST',
      headers: { Accept: 'application/json', ...headers },
      signal: controller.signal,
    });

    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }

    const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
    const code = record && typeof record.error === 'string' ? record.error : undefined;

    if (!response.ok) {
      const kind: ApiErrorKind = response.status === 401 ? 'unauthorized' : 'server';
      const message = code ? `Действие отклонено: ${code}` : `Сервер ответил HTTP ${response.status}`;
      throw new ApiError(kind, message, response.status, code);
    }

    if (!record) {
      throw new ApiError('parse', 'API вернул некорректный JSON', response.status);
    }

    return record as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ApiError('timeout', 'Превышено время ожидания');
    }
    throw new ApiError('network', 'Нет соединения с роутером');
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Запрос действия. Тяжёлые действия не выполняются: сервер отправляет код в
 * Telegram и возвращает request_id; выполнение — только через confirmAction.
 * Лёгкое действие client_kick выполняется сразу.
 */
export function requestAction(
  baseUrl: string,
  writeKey: string,
  action: ActionName,
  target?: string,
  arg?: string,
): Promise<ActionRequestResult> {
  const headers: Record<string, string> = {
    'X-Write-Key': writeKey,
    'X-Action': action,
  };
  if (target) headers['X-Action-Target'] = target;
  if (arg) headers['X-Action-Arg'] = arg;

  return actionPost<ActionRequestResult>(baseUrl, '/api/actions/request', headers);
}

export function confirmAction(
  baseUrl: string,
  writeKey: string,
  requestId: string,
  code: string,
  timeoutMs = 22000,
): Promise<ActionConfirmResult> {
  return actionPost<ActionConfirmResult>(baseUrl, '/api/actions/confirm', {
    'X-Write-Key': writeKey,
    'X-Request-Id': requestId,
    'X-Confirm-Code': code,
  }, timeoutMs);
}
