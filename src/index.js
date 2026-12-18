import { ADMIN_COMMANDS, createBot, USER_COMMANDS } from './bot.js';
import { loadEnv } from './config/env.js';
import { loadConfig } from './config/index.js';
import { BookingService } from './services/bookingService.js';
import { startReminders } from './services/reminders.js';
import { SheetsRepository } from './services/sheetsRepository.js';
import { logger } from './utils/logger.js';

async function main() {
  const env = loadEnv();
  const config = loadConfig();

  const repository = new SheetsRepository({ spreadsheetId: env.spreadsheetId, ...env.google });
  await repository.init();
  logger.info('Google Таблица подключена');

  const bookingService = new BookingService({ config, repository });
  const bot = createBot({ token: env.botToken, adminIds: env.adminIds, config, bookingService });

  await bot.api.setMyCommands(USER_COMMANDS);
  for (const chatId of env.adminIds) {
    await bot.api
      .setMyCommands(ADMIN_COMMANDS, { scope: { type: 'chat', chat_id: chatId } })
      .catch((err) => logger.warn(`Не удалось задать команды для админа ${chatId}: ${err.description ?? err.message}`));
  }

  const reminders = startReminders({ api: bot.api, bookingService, config });

  const shutdown = async (signal) => {
    logger.info(`Получен ${signal}, останавливаюсь…`);
    reminders.stop();
    await bot.stop();
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  await bot.start({ onStart: (me) => logger.info(`Бот @${me.username} запущен`) });
}

process.on('unhandledRejection', (reason) => logger.error('Unhandled rejection:', reason));

/** Подсказки для самых частых ошибок первого запуска. */
function startupHint(err) {
  const msg = `${err.message} ${err.response?.data?.error?.status ?? ''}`;
  if (/DECODER|PEM|private key/i.test(msg)) {
    return 'Проверьте GOOGLE_PRIVATE_KEY в .env: ключ целиком в двойных кавычках, переносы строк записаны как \\n.';
  }
  if (/invalid_grant|unauthorized_client/i.test(msg)) {
    return 'Google отклонил сервисный аккаунт: проверьте GOOGLE_SERVICE_ACCOUNT_EMAIL и что ключ не удалён.';
  }
  if (/PERMISSION_DENIED|caller does not have permission/i.test(msg)) {
    return 'Нет доступа к таблице: откройте её настройки доступа и добавьте email сервисного аккаунта как редактора.';
  }
  if (/NOT_FOUND|Requested entity was not found/i.test(msg)) return 'Таблица не найдена: проверьте SPREADSHEET_ID.';
  if (/has not been used|SERVICE_DISABLED/i.test(msg)) return 'Включите Google Sheets API в Google Cloud Console.';
  if (/401|Unauthorized/.test(msg)) return 'Telegram отклонил токен: проверьте BOT_TOKEN.';
  return '';
}

main().catch((err) => {
  logger.error('Не удалось запустить бота:', err.message);
  const hint = startupHint(err);
  if (hint) logger.error(`Подсказка: ${hint}`);
  process.exit(1);
});
