import { logger } from './logger.js';

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const RETRYABLE_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ENOTFOUND', 'ECONNREFUSED']);

function isRetryable(err) {
  const status = Number(err?.response?.status ?? err?.code);
  return RETRYABLE_STATUS.has(status) || RETRYABLE_CODES.has(err?.code);
}

/** Повторяет вызов при временных сбоях сети/квот Google с экспоненциальной паузой. */
export async function withRetry(fn, { attempts = 4, baseDelayMs = 500, label = 'request' } = {}) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= attempts || !isRetryable(err)) throw err;
      const delay = baseDelayMs * 2 ** (i - 1) + Math.floor(Math.random() * 200);
      logger.warn(`${label}: попытка ${i} не удалась (${err.message}), повтор через ${delay} мс`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}
