#!/usr/bin/env node
// Превращает JSON-ключ сервисного аккаунта в строки для .env.
// Использование: npm run key-to-env -- ./service-account.json
import { readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) {
  console.error('Укажите путь к JSON-ключу: npm run key-to-env -- ./service-account.json');
  process.exit(1);
}

const key = JSON.parse(readFileSync(file, 'utf8'));
if (!key.client_email || !key.private_key) {
  console.error('В файле нет client_email/private_key — это точно ключ сервисного аккаунта?');
  process.exit(1);
}

console.log(`GOOGLE_SERVICE_ACCOUNT_EMAIL=${key.client_email}`);
console.log(`GOOGLE_PRIVATE_KEY="${key.private_key.replace(/\n/g, '\\n')}"`);
console.error('\nСкопируйте эти две строки в .env, а JSON-файл удалите или храните вне репозитория.');
