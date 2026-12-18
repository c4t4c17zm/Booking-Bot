const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

function log(level, ...args) {
  if (LEVELS[level] < (LEVELS[process.env.LOG_LEVEL] ?? LEVELS.info)) return;
  const line = `[${new Date().toISOString()}] ${level.toUpperCase()}`;
  (level === 'error' ? console.error : console.log)(line, ...args);
}

export const logger = {
  debug: (...a) => log('debug', ...a),
  info: (...a) => log('info', ...a),
  warn: (...a) => log('warn', ...a),
  error: (...a) => log('error', ...a),
};
