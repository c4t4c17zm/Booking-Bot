import { escapeHtml } from './utils/errors.js';
import { humanDate } from './utils/time.js';

const price = (service) => (service?.price ? ` · ${service.price} ₽` : '');

export const welcomeText = (config, name) =>
  `Здравствуйте, ${escapeHtml(name)}! 👋\n\n` +
  `Я бот онлайн-записи в <b>${escapeHtml(config.businessName)}</b>.\n` +
  `Выберите услугу, дату и удобное время — я покажу только свободные окошки и напомню о визите заранее.`;

export const helpText = (isAdmin) =>
  [
    '<b>Что я умею</b>',
    '📅 Записаться — выбрать услугу, дату и время',
    '📋 Мои записи — посмотреть, перенести или отменить',
    '',
    '/book — новая запись',
    '/my — мои записи',
    ...(isAdmin
      ? [
          '',
          '<b>Команды администратора</b>',
          '/today — записи на сегодня',
          '/day ГГГГ-ММ-ДД — записи на дату',
          '/close [ГГГГ-ММ-ДД] — закрыть день для записи',
          '/open [ГГГГ-ММ-ДД] — открыть закрытый день',
          '/closed — список закрытых дней',
        ]
      : []),
  ].join('\n');

export const serviceLine = (s) => `${s.name} · ${s.durationMinutes} мин${price(s)}`;

export function bookingCard(b, config, { title } = {}) {
  const service = config.services.find((s) => s.id === b.serviceId);
  return [
    title ? `<b>${title}</b>\n` : '',
    `💇 ${escapeHtml(b.serviceName)}${price(service)}`,
    `📅 ${humanDate(b.date, config.timezone)}`,
    `🕒 ${b.time} (${b.duration} мин)`,
    config.address ? `📍 ${escapeHtml(config.address)}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

const clientRef = (b) =>
  `${escapeHtml(b.clientName)}${b.username ? ` (@${escapeHtml(b.username.replace(/^@/, ''))})` : ''} · <code>${b.chatId}</code>`;

export const adminNewBooking = (b, config) =>
  `🆕 <b>Новая запись</b>\n\n${bookingCard(b, config)}\n👤 ${clientRef(b)}`;

export const adminCancelled = (b, config) => `❌ <b>Клиент отменил запись</b>\n\n${bookingCard(b, config)}\n👤 ${clientRef(b)}`;

export const adminRescheduled = (prev, b, config) =>
  `🔁 <b>Запись перенесена</b>\n` +
  `Было: ${humanDate(prev.date, config.timezone)}, ${prev.time}\n\n` +
  `${bookingCard(b, config, { title: 'Стало:' })}\n👤 ${clientRef(b)}`;

export function dayAgenda(date, bookings, config, { closed = false } = {}) {
  const head = `📋 <b>Записи на ${humanDate(date, config.timezone)}</b>${closed ? ' · 🔒 день закрыт' : ''}`;
  if (bookings.length === 0) return `${head}\n\nЗаписей нет.`;
  const lines = bookings.map(
    (b) => `<b>${b.time}</b> — ${escapeHtml(b.serviceName)} (${b.duration} мин)\n      👤 ${clientRef(b)}`,
  );
  return `${head}\n\n${lines.join('\n')}\n\nВсего: ${bookings.length}`;
}

export function reminderText(b, hours, config) {
  const when =
    hours === 24 ? 'завтра' : hours % 24 === 0 ? `через ${hours / 24} дн.` : `через ${hours} ч`;
  return `⏰ <b>Напоминание:</b> ${when} вас ждут в ${escapeHtml(config.businessName)}!\n\n${bookingCard(b, config)}\n\nЕсли планы изменились, перенесите или отмените запись кнопкой ниже.`;
}
