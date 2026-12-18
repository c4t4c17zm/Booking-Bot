import { DateTime } from 'luxon';
import { validateConfig } from '../../src/config/index.js';

export const config = validateConfig({
  businessName: 'Тест',
  timezone: 'Europe/Moscow',
  slotStepMinutes: 30,
  bookingDaysAhead: 7,
  minLeadTimeMinutes: 60,
  cancelDeadlineMinutes: 120,
  reminders: { hoursBefore: [2, 24] },
  workingHours: {
    mon: { start: '10:00', end: '14:00' },
    tue: { start: '10:00', end: '14:00' },
    wed: { start: '10:00', end: '14:00' },
    thu: { start: '10:00', end: '14:00' },
    fri: { start: '10:00', end: '14:00' },
    sat: null,
    sun: null,
  },
  breaks: [{ start: '12:00', end: '12:30' }],
  services: [
    { id: 'cut', name: 'Стрижка', durationMinutes: 60 },
    { id: 'quick', name: 'Экспресс', durationMinutes: 30 },
  ],
});

// Понедельник 2026-12-14, 08:00 по Москве
export const at = (iso) => DateTime.fromISO(iso, { zone: 'Europe/Moscow' });
export const MONDAY_8AM = at('2026-12-14T08:00');

export const client = { chatId: 1001, name: 'Анна', username: 'anna' };
export const otherClient = { chatId: 2002, name: 'Борис', username: '' };
