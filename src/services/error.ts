import { createErrorHandler } from '../shared/errors';
import { showMessage } from '../ui';

export const handleError = createErrorHandler({
  notify: showMessage,
  // report: (error) => yourReporter(error), // 接入时自行脱敏，可选上报。
});
