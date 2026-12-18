import { DateTime } from 'luxon';
import { WEEKDAYS, toMinutes } from '../config/index.js';
import { DATE_FMT } from '../utils/time.js';

const fmt = (minutes) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;

export function workingHoursFor(config, date) {
  const dt = DateTime.fromISO(date, { zone: config.timezone });
  return config.workingHours[WEEKDAYS[dt.weekday - 1]] ?? null;
}

/**
 * Свободные времена начала для услуги на конкретную дату.
 * Чистая функция: всё нужное передаётся аргументами, поэтому легко тестируется.
 *
 * @param {object}   p
 * @param {object}   p.config        валидированный config.json
 * @param {string}   p.date          'YYYY-MM-DD'
 * @param {number}   p.duration      длительность услуги в минутах
 * @param {object[]} p.bookings      все записи (учитываются только активные на эту дату)
 * @param {string[]} p.closedDays    закрытые админом даты
 * @param {DateTime} p.now           текущий момент
 * @param {string}  [p.excludeBookingId] запись, которую переносим (её слот считаем свободным)
 * @returns {string[]} ['10:00', '10:30', ...]
 */
export function getFreeSlots({ config, date, duration, bookings, closedDays, now, excludeBookingId }) {
  if (closedDays.includes(date)) return [];
  const hours = workingHoursFor(config, date);
  if (!hours) return [];

  const busy = [
    ...config.breaks.map((b) => [toMinutes(b.start), toMinutes(b.end)]),
    ...bookings
      .filter((b) => b.status === 'active' && b.date === date && b.id !== excludeBookingId)
      .map((b) => [toMinutes(b.time), toMinutes(b.time) + b.duration]),
  ];

  const earliest = now.plus({ minutes: config.minLeadTimeMinutes });
  const day = DateTime.fromISO(date, { zone: config.timezone });
  const open = toMinutes(hours.start);
  const close = toMinutes(hours.end);
  const slots = [];

  for (let start = open; start + duration <= close; start += config.slotStepMinutes) {
    const end = start + duration;
    if (busy.some(([bs, be]) => overlaps(start, end, bs, be))) continue;
    if (day.plus({ minutes: start }) < earliest) continue;
    slots.push(fmt(start));
  }
  return slots;
}

/** Ближайшие даты (в пределах bookingDaysAhead), где есть хотя бы один свободный слот. */
export function getAvailableDates({ config, duration, bookings, closedDays, now, excludeBookingId }) {
  const today = now.setZone(config.timezone).startOf('day');
  const dates = [];
  for (let i = 0; i < config.bookingDaysAhead; i++) {
    const date = today.plus({ days: i }).toFormat(DATE_FMT);
    const free = getFreeSlots({ config, date, duration, bookings, closedDays, now, excludeBookingId });
    if (free.length > 0) dates.push(date);
  }
  return dates;
}

/** Проверка конкретного слота — используется перед сохранением, чтобы исключить гонки. */
export function isSlotFree(params, time) {
  return getFreeSlots(params).includes(time);
}
