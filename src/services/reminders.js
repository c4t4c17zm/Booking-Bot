import cron from 'node-cron';
import { logger } from '../utils/logger.js';
import { reminderText } from '../texts.js';
import { isUnreachableUser } from './notifier.js';

/**
 * Каждую минуту проверяет, кому пора напомнить о визите (по умолчанию за 24 и за 2 часа).
 * Факт отправки сохраняется в таблицу, поэтому после перезапуска бот не продублирует напоминание.
 */
export function startReminders({ api, bookingService, config }) {
  let running = false;

  async function tick() {
    if (running) return; // предыдущий проход ещё не закончился (медленная сеть)
    running = true;
    try {
      const due = await bookingService.dueReminders();
      for (const { booking, hours, markAsSent } of due) {
        try {
          await api.sendMessage(booking.chatId, reminderText(booking, hours, config), {
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: [[{ text: '📋 Управлять записью', callback_data: `my:v:${booking.id}` }]] },
          });
          await bookingService.markReminded(booking, markAsSent);
          logger.info(`Напоминание (${hours} ч) отправлено: запись ${booking.id}`);
        } catch (err) {
          if (isUnreachableUser(err)) {
            await bookingService.markReminded(booking, markAsSent);
            logger.warn(`Клиент ${booking.chatId} недоступен, напоминание по ${booking.id} пропущено`);
          } else {
            logger.error(`Ошибка напоминания по записи ${booking.id}:`, err.message);
          }
        }
      }
    } catch (err) {
      logger.error('Ошибка планировщика напоминаний:', err.message);
    } finally {
      running = false;
    }
  }

  const task = cron.schedule('* * * * *', tick, { timezone: config.timezone, name: 'reminders' });
  logger.info('Планировщик напоминаний запущен');
  return { stop: () => task.stop(), tick };
}
