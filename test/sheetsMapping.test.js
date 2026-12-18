import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookingToRow, rowToBooking } from '../src/services/sheetsRepository.js';

test('запись ↔ строка таблицы без потерь', () => {
  const booking = {
    id: 'a1b2c3d4',
    createdAt: '2026-12-14T08:00:00+03:00',
    status: 'active',
    serviceId: 'cut',
    serviceName: 'Стрижка',
    date: '2026-12-15',
    time: '10:00',
    duration: 60,
    clientName: 'Анна',
    username: 'anna',
    chatId: 1001,
    remindersSent: [24, 2],
  };
  const row = bookingToRow(booking);
  assert.equal(row[2], 'активна');
  assert.equal(row[9], '@anna');
  const back = rowToBooking(row, 5);
  assert.deepEqual({ ...back, row: undefined }, { ...booking, row: undefined, username: '@anna' });
});

test('пустые ячейки не ломают разбор', () => {
  const b = rowToBooking(['id1', '', 'отменена'], 2);
  assert.equal(b.status, 'cancelled');
  assert.deepEqual(b.remindersSent, []);
  assert.equal(b.chatId, 0);
});
