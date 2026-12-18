import { GrammyError } from 'grammy';
import { logger } from '../utils/logger.js';

/** Отправка сообщений администраторам. Ошибка доставки одному админу не мешает остальным. */
export function createNotifier(api, adminIds) {
  return {
    async toAdmins(text, extra = {}) {
      await Promise.all(
        adminIds.map((id) =>
          api.sendMessage(id, text, { parse_mode: 'HTML', ...extra }).catch((err) => {
            logger.warn(`Не удалось уведомить админа ${id}: ${err.description ?? err.message}`);
          }),
        ),
      );
    },
  };
}

/** Пользователь заблокировал бота или удалил чат — повторять отправку бессмысленно. */
export function isUnreachableUser(err) {
  return err instanceof GrammyError && (err.error_code === 403 || /chat not found/i.test(err.description));
}
