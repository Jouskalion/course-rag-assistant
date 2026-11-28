import type { ErrorEnvelope } from './generated';

export class ApiFailure extends Error {
  constructor(
    message: string,
    public readonly status: number | null,
    public readonly payload: ErrorEnvelope | null = null,
  ) {
    super(message);
    this.name = 'ApiFailure';
  }
}

interface RequestOptions extends RequestInit {
  json?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isErrorEnvelope(value: unknown): value is ErrorEnvelope {
  if (!isRecord(value) || typeof value.request_id !== 'string' || !isRecord(value.error)) return false;
  const { code, message, retryable, details } = value.error;
  return typeof code === 'string' && typeof message === 'string' && typeof retryable === 'boolean'
    && Array.isArray(details) && details.every(detail =>
      isRecord(detail) && typeof detail.field === 'string' && typeof detail.message === 'string');
}

export async function request<T = void>(path: string, { json, ...init }: RequestOptions = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Accept')) headers.set('Accept', 'application/json');
  const body = json === undefined ? init.body : JSON.stringify(json);
  if (typeof body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch('/api/v1' + path, { ...init, headers, body });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new ApiFailure('无法连接后端，请确认服务已启动后重试。', null);
  }

  if (response.status === 204) return undefined as T;

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    if (init.signal?.aborted) throw error;
    if (response.ok) throw new ApiFailure('后端返回了无法读取的响应。', response.status);
  }

  if (!response.ok) {
    const envelope = isErrorEnvelope(payload) ? payload : null;
    throw new ApiFailure(
      envelope?.error.message ?? `请求失败（HTTP ${response.status}）。`,
      response.status,
      envelope,
    );
  }
  return payload as T;
}
