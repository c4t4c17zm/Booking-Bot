import { InlineKeyboard, Keyboard } from 'grammy';
import { packDate, packTime, shortDate } from '../utils/time.js';
import { serviceLine } from '../texts.js';

export const BTN_BOOK = '📅 Записаться';
export const BTN_MY = '📋 Мои записи';

export const mainMenu = () => new Keyboard().text(BTN_BOOK).text(BTN_MY).resized().persistent();

/** Раскладывает кнопки в ряды по `perRow` штук. */
function grid(kb, items, perRow) {
  items.forEach((item, i) => {
    kb.text(item.text, item.data);
    if ((i + 1) % perRow === 0) kb.row();
  });
  if (items.length % perRow !== 0) kb.row();
  return kb;
}

export function servicesKeyboard(services) {
  const kb = new InlineKeyboard();
  for (const s of services) kb.text(serviceLine(s), `bk:s:${s.id}`).row();
  return kb;
}

/**
 * Клавиатура дат. `prefix` определяет сценарий:
 *   bk:d:<serviceId>  — новая запись
 *   my:rd:<bookingId> — перенос
 */
export function datesKeyboard(dates, zone, prefix, backData) {
  const kb = grid(
    new InlineKeyboard(),
    dates.map((d) => ({ text: shortDate(d, zone), data: `${prefix}:${packDate(d)}` })),
    3,
  );
  return kb.text('« Назад', backData);
}

export function timesKeyboard(times, prefix, date, backData) {
  const kb = grid(
    new InlineKeyboard(),
    times.map((t) => ({ text: t, data: `${prefix}:${packDate(date)}:${packTime(t)}` })),
    4,
  );
  return kb.text('« Другая дата', backData);
}

export const confirmKeyboard = (yesData, backData) =>
  new InlineKeyboard().text('✅ Подтвердить', yesData).text('« Назад', backData);

export function myBookingsKeyboard(bookings, zone) {
  const kb = new InlineKeyboard();
  for (const b of bookings) kb.text(`${shortDate(b.date, zone)} ${b.time} · ${b.serviceName}`, `my:v:${b.id}`).row();
  return kb.text('📅 Новая запись', 'bk:svc');
}

export const manageBookingKeyboard = (id) =>
  new InlineKeyboard()
    .text('🔁 Перенести', `my:r:${id}`)
    .text('❌ Отменить', `my:c:${id}`)
    .row()
    .text('« К списку', 'my:list');
