import { GrammyError } from 'grammy';

const isNotModified = (err) => err instanceof GrammyError && /message is not modified/i.test(err.description);

/**
 * Показывает экран: при нажатии кнопки редактирует то же сообщение (меньше мусора в чате),
 * иначе отправляет новое. Если сообщение слишком старое и не редактируется — шлёт новое.
 */
export async function render(ctx, text, replyMarkup) {
  const options = { parse_mode: 'HTML', reply_markup: replyMarkup, link_preview_options: { is_disabled: true } };
  if (ctx.callbackQuery?.message) {
    try {
      await ctx.editMessageText(text, options);
      return;
    } catch (err) {
      if (isNotModified(err)) return; // повторное нажатие той же кнопки — ничего не меняем
      if (!(err instanceof GrammyError && err.error_code === 400)) throw err;
    }
  }
  await ctx.reply(text, options);
}

export function clientFromCtx(ctx) {
  const { id, first_name: first, last_name: last, username } = ctx.from;
  return { chatId: id, name: [first, last].filter(Boolean).join(' ') || 'Клиент', username: username ?? '' };
}

// Фрагменты регулярок для callback_data
export const RE = {
  svc: '([\\w-]{1,16})',
  id: '([0-9a-f]{8})',
  date: '(\\d{8})',
  time: '(\\d{4})',
};
