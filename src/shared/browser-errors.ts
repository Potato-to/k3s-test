import type { App } from 'vue';
import { AppError, getErrorStack, type ErrorHandler } from './errors';

function resolveSource(filename: string): string {
  try {
    return new URL(filename, document.baseURI).href;
  } catch {
    return filename;
  }
}

function stackStartsAt(stack: string, filename: string, line: number, column: number): boolean {
  for (const frame of stack.split('\n')) {
    const position =
      /^\s*at\s+(?:.* \((.*):(\d+):(\d+)\)|(.*):(\d+):(\d+))\s*$/.exec(frame) ??
      /^.*?@(.+):(\d+):(\d+)\s*$/.exec(frame);
    if (!position) continue;
    return (
      resolveSource(position[1] ?? position[4]!) === filename &&
      Number(position[2] ?? position[5]) === line &&
      Number(position[3] ?? position[6]) === column
    );
  }
  return false;
}

export function installBrowserErrors(app: App, handleError: ErrorHandler) {
  const previous = app.config.errorHandler;
  app.config.errorHandler = (error) => {
    handleError(error);
  };
  const disposeWindow = installWindowErrors(handleError);
  return () => {
    app.config.errorHandler = previous;
    disposeWindow();
  };
}

export function installWindowErrors(handleError: ErrorHandler) {
  const onError = (event: Event) => {
    if (event.target instanceof Element && event.target !== document.documentElement) {
      handleError(new AppError('resource'));
      return;
    }

    const { error, message, filename, lineno, colno } = event as ErrorEvent;
    const source = filename && resolveSource(filename);
    const location =
      source && lineno > 0 ? [source, lineno, colno].filter(Boolean).join(':') : undefined;
    const stack = getErrorStack(error);
    if (
      (stack && (!location || stackStartsAt(stack, source, lineno, colno))) ||
      (error != null &&
        !location &&
        !message &&
        (typeof error === 'object' || typeof error === 'function'))
    ) {
      handleError(error);
      return;
    }

    const detail = stack ? '浏览器报告的抛出位置' : message || '浏览器未提供异常消息';
    handleError(error ?? null, {
      sourceDetail: location
        ? `${detail}\n    at ${location}`
        : source
          ? `${detail}\n浏览器报告的地址：${source}（未提供源码位置或调用堆栈）`
          : detail,
      sourceLocation: location,
    });
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    handleError(event.reason);
  };
  window.addEventListener('error', onError, true);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('error', onError, true);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}
