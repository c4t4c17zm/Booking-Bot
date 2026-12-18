import { BookingError } from '../utils/errors.js';

export const GENERIC_ERROR = '😔 Что-то пошло не так. Попробуйте ещё раз через минуту или нажмите /start.';

/**
 * Общая «страховка» для каждого апдейта:
 *  1. Пока обрабатывается нажатие кнопки, повторные нажатия того же пользователя
 *     отбрасываются (защита от двойного клика и дублей записи).
 *  2. Ожидаемые ошибки бизнес-логики (BookingError) показываются пользователю
 *     всплывающим окном или сообщением, а не роняют обработку.
 *  3. На любой callback-запрос гарантированно отправляется ответ, чтобы у кнопки
 *     не висели «часики». Непредвиденные ошибки пробрасываются дальше в bot.catch для логов.
 */
export function interactionGuard() {
  const busy = new Set();

  return async (ctx, next) => {
    if (!ctx.callbackQuery) {
      try {
        return await next();
      } catch (err) {
        if (err instanceof BookingError) return ctx.reply(err.userMessage);
        throw err;
      }
    }

    const userId = ctx.from.id;
    if (busy.has(userId)) {
      await ctx.answerCallbackQuery({ text: '⏳ Секунду, обрабатываю предыдущее нажатие…' }).catch(() => {});
      return;
    }

    busy.add(userId);
    let answered = false;
    const originalAnswer = ctx.answerCallbackQuery.bind(ctx);
    ctx.answerCallbackQuery = (...args) => {
      answered = true;
      return originalAnswer(...args);
    };
    const answerOnce = (opts) => (answered ? Promise.resolve() : ctx.answerCallbackQuery(opts).catch(() => {}));

    try {
      await next();
    } catch (err) {
      if (err instanceof BookingError) {
        if (answered) await ctx.reply(err.userMessage);
        else await answerOnce({ text: err.userMessage, show_alert: true });
        return;
      }
      await answerOnce({ text: GENERIC_ERROR, show_alert: true });
      throw err;
    } finally {
      busy.delete(userId);
      await answerOnce();
    }
  };
}
