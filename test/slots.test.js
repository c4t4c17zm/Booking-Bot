import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getAvailableDates, getFreeSlots } from '../src/services/slots.js';
import { at, config, MONDAY_8AM } from './helpers/fixtures.js';

const base = { config, bookings: [], closedDays: [], now: MONDAY_8AM };

test('слоты учитывают рабочие часы, длительность и перерыв', () => {
  const slots = getFreeSlots({ ...base, date: '2026-12-14', duration: 60 });
  // 10:00–14:00, перерыв 12:00–12:30, услуга 60 мин
  assert.deepEqual(slots, ['10:00', '10:30', '11:00', '12:30', '13:00']);
});

test('занятые записи исключаются с учётом их длительности', () => {
  const bookings = [{ id: 'a', status: 'active', date: '2026-12-14', time: '10:30', duration: 60 }];
  const slots = getFreeSlots({ ...base, bookings, date: '2026-12-14', duration: 30 });
  assert.deepEqual(slots, ['10:00', '11:30', '12:30', '13:00', '13:30']);
});

test('отменённые записи не занимают слот', () => {
  const bookings = [{ id: 'a', status: 'cancelled', date: '2026-12-14', time: '10:00', duration: 60 }];
  assert.ok(getFreeSlots({ ...base, bookings, date: '2026-12-14', duration: 60 }).includes('10:00'));
});

test('при переносе собственный слот записи считается свободным', () => {
  const bookings = [{ id: 'me', status: 'active', date: '2026-12-14', time: '10:00', duration: 60 }];
  const params = { ...base, bookings, date: '2026-12-14', duration: 60 };
  assert.ok(!getFreeSlots(params).includes('10:00'));
  assert.ok(getFreeSlots({ ...params, excludeBookingId: 'me' }).includes('10:00'));
});

test('нельзя записаться в прошлое и раньше минимального запаса времени', () => {
  const slots = getFreeSlots({ ...base, now: at('2026-12-14T10:15'), date: '2026-12-14', duration: 30 });
  assert.equal(slots[0], '11:30'); // 10:15 + 60 мин = 11:15 → ближайший шаг 11:30
});

test('выходные и закрытые дни не возвращают слотов', () => {
  assert.deepEqual(getFreeSlots({ ...base, date: '2026-12-19', duration: 30 }), []); // суббота
  assert.deepEqual(getFreeSlots({ ...base, closedDays: ['2026-12-15'], date: '2026-12-15', duration: 30 }), []);
});

test('список дат содержит только дни со свободными слотами', () => {
  const dates = getAvailableDates({ ...base, closedDays: ['2026-12-16'], duration: 60 });
  assert.deepEqual(dates, ['2026-12-14', '2026-12-15', '2026-12-17', '2026-12-18']);
});

test('полностью занятый день пропадает из выбора', () => {
  const bookings = ['10:00', '11:00', '12:30', '13:00'].map((time, i) => ({
    id: String(i), status: 'active', date: '2026-12-15', time, duration: time === '12:30' ? 30 : 60,
  }));
  const dates = getAvailableDates({ ...base, bookings, duration: 60 });
  assert.ok(!dates.includes('2026-12-15'));
});
