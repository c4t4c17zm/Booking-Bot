import 'dotenv/config';

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Переменная окружения ${name} не задана. Скопируйте .env.example в .env и заполните его.`);
  }
  return value;
}

/** Читает и проверяет секреты из .env. Вызывается один раз при старте. */
export function loadEnv() {
  const botToken = required('BOT_TOKEN');
  const adminIds = required('ADMIN_IDS')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);

  if (adminIds.length === 0) {
    throw new Error('ADMIN_IDS должен содержать хотя бы один числовой Telegram ID.');
  }

  return {
    botToken,
    adminIds,
    spreadsheetId: required('SPREADSHEET_ID'),
    google: {
      email: required('GOOGLE_SERVICE_ACCOUNT_EMAIL'),
      // В .env ключ хранится одной строкой с \n — превращаем обратно в переносы.
      privateKey: required('GOOGLE_PRIVATE_KEY').replace(/\\n/g, '\n'),
    },
  };
}
