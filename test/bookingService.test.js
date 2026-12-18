import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BookingService } from '../src/services/bookingService.js';
import { MemoryRepository } from './helpers/memoryRepository.js';
import { at, client, config, MONDAY_8AM, otherClient } from './helpers/fixtures.js';

function setup({ now = MONDAY_8AM, ...repoData } = {}) {
  const repository = new MemoryRepository(repoData);
  const clock = { now };
  const service = new BookingService({ config, repository, clock: () => clock.now });
  return { service, repository, clock };
}

const slot = { serviceId: 'cut', date: '2026-12-15', time: '10:00' };

test('создание записи сохраняет её и убирает слот из выбора', async () => {
  const { service, repository } = setup();
  const { booking, duplicate } = await service.createBooking({ ...slot, client });
  assert.equal(duplicate, false);
  assert.equal(repository.bookings.length, 1);
  assert.equal(booking.status, 'active');
  assert.ok(!(await service.freeSlots('cut', '2026-12-15')).includes('10:00'));
});

test('повторное нажатие «Подтвердить» не создаёт дубликат', async () => {
  const { service, repository } = setup();
  await service.createBooking({ ...slot, client });
  const second = await service.createBooking({ ...slot, client });
  assert.equal(second.duplicate, true);
  assert.equal(repository.bookings.length, 1);
});

test('два клиента одновременно: второй получает SLOT_TAKEN', async () => {
  const { service, repository } = setup();
  const results = await Promise.allSettled([
    service.createBooking({ ...slot, client }),
    service.createBooking({ ...slot, client: otherClient }),
  ]);
  assert.equal(results[0].status, 'fulfilled');
  assert.equal(results[1].status, 'rejected');
  assert.equal(results[1].reason.code, 'SLOT_TAKEN');
  assert.equal(repository.bookings.length, 1);
});

test('запись на закрытый день отклоняется', async () => {
  const { service } = setup({ closedDays: ['2026-12-15'] });
  await assert.rejects(service.createBooking({ ...slot, client }), { code: 'DAY_CLOSED' });
});

test('неизвестная услуга и мусорные дата/время отклоняются', async () => {
  const { service } = setup();
  await assert.rejects(service.createBooking({ ...slot, serviceId: 'nope', client }), { code: 'UNKNOWN_SERVICE' });
  await assert.rejects(service.createBooking({ ...slot, date: '2026-13-45', client }), { code: 'INVALID_SLOT' });
  await assert.rejects(service.createBooking({ ...slot, time: '10:10', client }), { code: 'SLOT_TAKEN' });
});

test('отмена: освобождает слот, повторная отмена даёт понятную ошибку', async () => {
  const { service } = setup();
  const { booking } = await service.createBooking({ ...slot, client });
  await service.cancelBooking(booking.id, client.chatId);
  assert.ok((await service.freeSlots('cut', '2026-12-15')).includes('10:00'));
  await assert.rejects(service.cancelBooking(booking.id, client.chatId), { code: 'ALREADY_CANCELLED' });
});

test('нельзя отменить чужую запись', async () => {
  const { service } = setup();
  const { booking } = await service.createBooking({ ...slot, client });
  await assert.rejects(service.cancelBooking(booking.id, otherClient.chatId), { code: 'NOT_FOUND' });
});

test('отмена позже дедлайна запрещена', async () => {
  const { service, clock } = setup();
  const { booking } = await service.createBooking({ ...slot, client });
  clock.now = at('2026-12-15T08:30'); // до записи 90 мин, дедлайн 120
  await assert.rejects(service.cancelBooking(booking.id, client.chatId), { code: 'TOO_LATE' });
});

test('перенос меняет время, освобождает старый слот и сбрасывает напоминания', async () => {
  const { service } = setup();
  const { booking } = await service.createBooking({ ...slot, client });
  await service.markReminded(booking, [24]);
  const { booking: moved, unchanged } = await service.rescheduleBooking(booking.id, client.chatId, '2026-12-17', '11:00');
  assert.equal(unchanged, false);
  assert.equal(moved.date, '2026-12-17');
  assert.deepEqual(moved.remindersSent, []);
  assert.ok((await service.freeSlots('cut', '2026-12-15')).includes('10:00'));
  // повторное нажатие подтверждения переноса
  const again = await service.rescheduleBooking(booking.id, client.chatId, '2026-12-17', '11:00');
  assert.equal(again.unchanged, true);
});

test('перенос на соседний слот, перекрывающийся с самой записью, разрешён', async () => {
  const { service } = setup();
  const { booking } = await service.createBooking({ ...slot, client });
  const { booking: moved } = await service.rescheduleBooking(booking.id, client.chatId, '2026-12-15', '10:30');
  assert.equal(moved.time, '10:30');
});

test('перенос на занятый слот отклоняется', async () => {
  const { service } = setup();
  const { booking } = await service.createBooking({ ...slot, client });
  await service.createBooking({ ...slot, time: '13:00', client: otherClient });
  await assert.rejects(service.rescheduleBooking(booking.id, client.chatId, '2026-12-15', '13:00'), {
    code: 'SLOT_TAKEN',
  });
});

test('напоминания: 24 ч, затем 2 ч, без повторов', async () => {
  const { service, clock } = setup();
  const { booking } = await service.createBooking({ ...slot, client }); // вт 10:00, создана за 26 ч

  assert.equal((await service.dueReminders()).length, 0);

  clock.now = at('2026-12-14T10:00');
  let due = await service.dueReminders();
  assert.equal(due.length, 1);
  assert.equal(due[0].hours, 24);
  await service.markReminded(due[0].booking, due[0].markAsSent);
  assert.equal((await service.dueReminders()).length, 0);

  clock.now = at('2026-12-15T08:00');
  due = await service.dueReminders();
  assert.equal(due[0].hours, 2);
  await service.markReminded(due[0].booking, due[0].markAsSent);
  assert.equal((await service.dueReminders()).length, 0);
  assert.ok(booking.id);
});

test('напоминания: запись менее чем за 24 ч не получает «суточного» напоминания', async () => {
  const { service, clock } = setup({ now: at('2026-12-14T12:00') });
  const { booking } = await service.createBooking({ ...slot, client }); // за 22 ч
  assert.deepEqual(booking.remindersSent, [24]);
  clock.now = at('2026-12-15T08:00');
  const due = await service.dueReminders();
  assert.equal(due.length, 1);
  assert.equal(due[0].hours, 2);
});

test('напоминания: если бот «проспал» окно 24 ч, уходит только одно (2 ч)', async () => {
  const { service, clock } = setup();
  await service.createBooking({ ...slot, client });
  clock.now = at('2026-12-15T08:30');
  const due = await service.dueReminders();
  assert.equal(due.length, 1);
  assert.equal(due[0].hours, 2);
  assert.deepEqual(due[0].markAsSent.sort(), [2, 24]);
});

test('отменённые записи не получают напоминаний', async () => {
  const { service, clock } = setup();
  const { booking } = await service.createBooking({ ...slot, client });
  await service.cancelBooking(booking.id, client.chatId);
  clock.now = at('2026-12-15T08:30');
  assert.equal((await service.dueReminders()).length, 0);
});

test('закрытие дня: повтор не дублирует, существующие записи возвращаются для админа', async () => {
  const { service, repository } = setup();
  await service.createBooking({ ...slot, client });
  const first = await service.closeDay('2026-12-15', 1);
  assert.equal(first.alreadyClosed, false);
  assert.equal(first.bookings.length, 1);
  const second = await service.closeDay('2026-12-15', 1);
  assert.equal(second.alreadyClosed, true);
  assert.deepEqual(repository.closed, ['2026-12-15']);
  assert.ok(!(await service.availableDates('cut')).includes('2026-12-15'));

  assert.equal((await service.openDay('2026-12-15')).wasClosed, true);
  assert.equal((await service.openDay('2026-12-15')).wasClosed, false);
});

test('записи на сегодня отсортированы по времени и без отменённых', async () => {
  const { service } = setup({ now: at('2026-12-14T07:00') });
  await service.createBooking({ serviceId: 'quick', date: '2026-12-14', time: '13:00', client });
  const { booking } = await service.createBooking({ serviceId: 'quick', date: '2026-12-14', time: '10:00', client: otherClient });
  await service.createBooking({ serviceId: 'quick', date: '2026-12-14', time: '11:00', client });
  await service.cancelBooking(booking.id, otherClient.chatId);
  const today = await service.bookingsOn(service.today());
  assert.deepEqual(today.map((b) => b.time), ['11:00', '13:00']);
});
