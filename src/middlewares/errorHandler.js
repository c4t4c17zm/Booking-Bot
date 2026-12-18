import { GrammyError, HttpError } from 'grammy';
import { logger } from '../utils/logger.js';
import { GENERIC_ERROR } from './interactionGuard.js';

/** Последний рубеж: логируем непредвиденную ошибку и вежливо сообщаем пользователю. */
export async function errorHandler(err) {
  const { ctx, error } = err;
  const where = `update ${ctx?.update?.update_id}`;

  if (error instanceof GrammyError) {
    logger.error(`${where}: ошибка Telegram API — ${error.description}`);
  } else if (error instanceof HttpError) {
    logger.error(`${where}: нет связи с Telegram —`, error.error?.message ?? error.message);
    return; // ответить пользователю всё равно не получится
  } else {
    logger.error(`${where}: необработанная ошибка —`, error);
  }

  // На нажатия кнопок уже ответил interactionGuard всплывающим окном.
  if (ctx.callbackQuery || !ctx.chat) return;
  await ctx.reply(GENERIC_ERROR).catch(() => {});
}
