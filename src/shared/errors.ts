export type ErrorKind =
  | 'offline'
  | 'network'
  | 'timeout'
  | 'http'
  | 'business'
  | 'runtime'
  | 'resource'
  | 'cancelled'
  | 'unknown';

export class AppError extends Error {
  readonly kind: ErrorKind;
  readonly status?: number;
  readonly code?: string | number;
  constructor(
    kind: ErrorKind,
    message?: string,
    details: {
      status?: number;
      code?: string | number;
      cause?: unknown;
    } = {},
  ) {
    super(safeMessage(message) ?? fallbackMessage(kind, details.status), { cause: details.cause });
    if (details.cause !== undefined && !Object.prototype.hasOwnProperty.call(this, 'cause')) {
      Object.defineProperty(this, 'cause', {
        value: details.cause,
        configurable: true,
        writable: true,
      });
    }
    this.name = 'AppError';
    this.kind = kind;
    this.status = details.status;
    this.code = details.code;
  }
}

export function safeMessage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const message = value.trim();
  if (
    !message ||
    message.length > 160 ||
    /[<>\r\n]|(?:Error:|Exception:)|\bat\s+\S+\s*\(/i.test(message)
  )
    return undefined;
  return message;
}

export function fallbackMessage(kind: ErrorKind, status?: number): string {
  if (kind === 'http') {
    if (status && status >= 500) return '服务器异常，请稍后重试';
    return (
      (
        {
          401: '请求未通过身份验证',
          403: '暂无权限执行此操作',
          404: '请求的资源不存在',
          429: '请求过于频繁，请稍后重试',
        } as Record<number, string>
      )[status ?? 0] ?? '请求失败，请稍后重试'
    );
  }
  return {
    offline: '网络连接已断开，请检查网络',
    network: '网络连接异常，请稍后重试',
    timeout: '请求超时，请稍后重试',
    business: '操作失败，请稍后重试',
    runtime: '页面出现异常，请刷新或稍后重试',
    resource: '页面资源加载失败，请刷新重试',
    cancelled: '请求已取消',
    unknown: '出现异常，请稍后重试',
  }[kind];
}

function isErrorObject(value: unknown): value is Record<string, unknown> {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

function record(value: unknown): Record<string, unknown> {
  return isErrorObject(value) ? value : {};
}

function readErrorProperty(value: unknown, key: string): unknown {
  try {
    return record(value)[key];
  } catch {
    // A thrown value can have accessors that throw while being inspected.
    return undefined;
  }
}

export function getErrorStack(value: unknown): string | undefined {
  const stack = readErrorProperty(value, 'stack');
  return typeof stack === 'string' && stack.trim() ? stack : undefined;
}

export function normalizeError(
  value: unknown,
  fallbackKind: 'runtime' | 'unknown' = 'unknown',
): AppError {
  if (value instanceof AppError) return value;
  const response = readErrorProperty(value, 'response');
  const status = readErrorProperty(response, 'status');
  const code = readErrorProperty(value, 'code');
  if (code === 'ERR_CANCELED' || readErrorProperty(value, 'name') === 'AbortError')
    return new AppError('cancelled', undefined, { cause: value });
  if (typeof status === 'number') return new AppError('http', undefined, { status, cause: value });
  if (code === 'ECONNABORTED' || code === 'ETIMEDOUT' || code === 'ERR_TIMEOUT') {
    return new AppError('timeout', undefined, { cause: value });
  }
  if (
    readErrorProperty(value, 'isAxiosError') === true &&
    (code === 'ERR_NETWORK' || readErrorProperty(value, 'request'))
  ) {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    return new AppError(offline ? 'offline' : 'network', undefined, { cause: value });
  }
  return new AppError(value instanceof Error ? 'runtime' : fallbackKind, undefined, {
    cause: value,
  });
}

export interface HandleOptions {
  silent?: boolean;
  sourceDetail?: string;
  sourceLocation?: string;
}
export type ErrorHandler = (error: unknown, options?: HandleOptions) => AppError;

const silentErrors = new WeakSet<AppError>();
const sourceDetails = new WeakMap<AppError, string>();
export function silenceError(error: AppError): AppError {
  silentErrors.add(error);
  return error;
}

export function logError(error: AppError): void {
  const original = error.cause === undefined ? error : error.cause;
  const sourceDetail = sourceDetails.get(error);
  if (
    sourceDetail ||
    (isErrorObject(original) &&
      !(original instanceof Error) &&
      (getErrorStack(original) || readErrorProperty(original, 'cause') !== undefined))
  ) {
    const stack = getErrorDetails(error);
    if (stack) {
      // DevTools renders stack frames for Error objects.
      const [message] = stack.split('\n', 1);
      const diagnostic = new Error(message?.replace(/^Error: /, ''), { cause: original });
      diagnostic.stack = stack;
      console.error(diagnostic);
      return;
    }
  }
  // Keep the real Error object so DevTools can render its original stack.
  console.error(original);
}

export function getErrorDetails(error: AppError): string | undefined {
  const sourceDetail = sourceDetails.get(error);
  let current: unknown = error.cause;
  if (current === undefined) {
    const stack =
      error.kind === 'unknown' || error.kind === 'resource' ? undefined : getErrorStack(error);
    return [stack, sourceDetail].filter(Boolean).join('\n\n') || undefined;
  }

  const seen = new Set<unknown>([error]);
  const details: string[] = [];
  while (current != null && !seen.has(current)) {
    seen.add(current);
    const detail =
      getErrorStack(current) ??
      (typeof current === 'string' ? current : readErrorProperty(current, 'message'));
    if (typeof detail === 'string' && detail) details.push(detail);
    current = readErrorProperty(current, 'cause');
  }
  const chain = details.reverse().join('\n\n由此引发\n');
  return [chain, sourceDetail].filter(Boolean).join('\n\n') || undefined;
}

export function createErrorHandler(options: {
  notify: (message: string) => void;
  report?: (error: AppError) => void | Promise<void>;
  log?: (error: AppError) => void;
  dedupeMs?: number;
  now?: () => number;
}): ErrorHandler {
  const normalized = new WeakMap<object, AppError>();
  const handled = new WeakSet<object>();
  const loggedLocations = new WeakMap<AppError, Set<string>>();
  const recent = new Map<string, number>();
  const now = options.now ?? Date.now;
  return (value, handleOptions = {}) => {
    const object = isErrorObject(value) ? value : undefined;
    const { sourceDetail, sourceLocation } = handleOptions;
    const error =
      (object && normalized.get(object)) ||
      normalizeError(value, sourceDetail ? 'runtime' : 'unknown');
    if (object) normalized.set(object, error);
    if (error.kind === 'cancelled') return error;
    const alreadyHandled = handled.has(error);
    const locations = loggedLocations.get(error);
    const hasNewLocation = sourceLocation !== undefined && !locations?.has(sourceLocation);
    if (alreadyHandled && !hasNewLocation) return error;
    if (hasNewLocation) {
      if (locations) locations.add(sourceLocation);
      else loggedLocations.set(error, new Set([sourceLocation]));
    }
    if (sourceDetail) sourceDetails.set(error, sourceDetail);
    handled.add(error);
    try {
      (options.log ?? logError)(error);
    } catch {
      /* logging failure must not suppress notification or recurse */
    }
    if (alreadyHandled) return error;
    // Reporting is isolated: a failing reporter must not create an error loop.
    try {
      void Promise.resolve(options.report?.(error)).catch(() => undefined);
    } catch {
      /* isolated */
    }
    if (handleOptions.silent || silentErrors.has(error)) return error;
    const time = now();
    const windowMs = options.dedupeMs ?? 2000;
    for (const [key, timestamp] of recent) if (time - timestamp >= windowMs) recent.delete(key);
    const key = error.kind + ':' + error.status + ':' + error.message;
    if (recent.has(key)) return error;
    recent.set(key, time);
    try {
      options.notify(error.message);
    } catch {
      /* message failure must not recurse */
    }
    return error;
  };
}
