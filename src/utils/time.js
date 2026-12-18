import { DateTime } from 'luxon';

export const DATE_FMT = 'yyyy-MM-dd';

export function nowIn(zone) {
  return DateTime.now().setZone(zone);
}

/** Начало записи как DateTime в часовом поясе салона. */
export function bookingStart(booking, zone) {
  return DateTime.fromISO(`${booking.date}T${booking.time}`, { zone });
}

export function isValidDate(date) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && DateTime.fromISO(date).isValid;
}

export function isValidTime(time) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

/** «пт, 19 декабря» */
export function humanDate(date, zone) {
  return DateTime.fromISO(date, { zone }).setLocale('ru').toFormat('ccc, d MMMM');
}

/** «Пт 19.12» — коротко для кнопок */
export function shortDate(date, zone) {
  const dt = DateTime.fromISO(date, { zone }).setLocale('ru');
  const wd = dt.toFormat('ccc');
  return `${wd.charAt(0).toUpperCase()}${wd.slice(1)} ${dt.toFormat('dd.MM')}`;
}

// Компактная форма для callback_data (лимит Telegram — 64 байта).
export const packDate = (date) => date.replaceAll('-', '');
export const unpackDate = (s) => (/^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : null);
export const packTime = (time) => time.replace(':', '');
export const unpackTime = (s) => (/^\d{4}$/.test(s) ? `${s.slice(0, 2)}:${s.slice(2)}` : null);
