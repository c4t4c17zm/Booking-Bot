import { Bot } from 'grammy';
import { adminHandlers } from './handlers/admin.js';
import { bookingHandlers } from './handlers/booking.js';
import { myBookingsHandlers } from './handlers/myBookings.js';
import { startHandlers } from './handlers/start.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { interactionGuard } from './middlewares/interactionGuard.js';
import { createNotifier } from './services/notifier.js';

export const USER_COMMANDS = [
  { command: 'start', description: 'Главное меню' },
  { command: 'book', description: 'Записаться' },
  { command: 'my', description: 'Мои записи' },
  { command: 'help', description: 'Помощь' },
];
export const ADMIN_COMMANDS = [
  ...USER_COMMANDS,
  { command: 'today', description: 'Записи на сегодня' },
  { command: 'day', description: 'Записи на дату' },
  { command: 'close', description: 'Закрыть день' },
  { command: 'open', description: 'Открыть день' },
  { command: 'closed', description: 'Закрытые дни' },
];

/**
 * Собирает бота из готовых зависимостей. Вынесено из index.js,
 * чтобы в тестах можно было подставить хранилище в памяти и фейковый Telegram API.
 */
export function createBot({ token, adminIds, config, bookingService, botConfig }) {
  const bot = new Bot(token, botConfig);
  const isAdmin = (id) => adminIds.includes(id);
  const notifier = createNotifier(bot.api, adminIds);
  const deps = { bookingService, config, notifier, isAdmin };

  // Принимаем только личные сообщения: запись в группах не имеет смысла.
  bot.chatType('private').use(
    interactionGuard(),
    startHandlers(deps),
    bookingHandlers(deps),
    myBookingsHandlers(deps),
    adminHandlers(deps),
  );

  // Кнопки, которые не распознал ни один обработчик (например, из старой версии бота).
  bot.on('callback_query:data', (ctx) =>
    ctx.answerCallbackQuery({ text: 'Кнопка устарела. Нажмите /start, чтобы начать заново.', show_alert: true }),
  );

  bot.catch(errorHandler);
  return bot;
}
