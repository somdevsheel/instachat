/**
 * App logger for web and mobile.
 *
 * Development builds print to the console as before. Production builds
 * print nothing: console output there ends up in device logs (readable
 * via adb / Xcode on any phone) and the browser console, and these
 * messages often include API responses and user data.
 *
 * Errors in production go to the reporter set with setErrorReporter
 * (e.g. Sentry), if one is set; otherwise they're dropped too.
 */
import { IS_DEV } from '../platform';

let errorReporter = null;

/** reporter(error, context): called for logger.error in production. */
export const setErrorReporter = (reporter) => {
  errorReporter = typeof reporter === 'function' ? reporter : null;
};

const devOnly = (method) => (...args) => {
  if (IS_DEV) console[method](...args);
};

const logger = {
  debug: devOnly('log'),
  info: devOnly('info'),
  warn: devOnly('warn'),
  error: (...args) => {
    if (IS_DEV) {
      console.error(...args);
      return;
    }
    if (!errorReporter) return;
    try {
      const err = args.find((a) => a instanceof Error) || new Error(String(args[0]));
      errorReporter(err, { messages: args.filter((a) => typeof a === 'string') });
    } catch {
      // Never let reporting break the caller.
    }
  },
};

export default logger;
