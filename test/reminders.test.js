import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GrammyError } from 'grammy';
import { BookingService } from '../src/services/bookingService.js';
import { startReminders } from '../src/services/reminders.js';
import { MemoryRepository } from './helpers/memoryRepository.js';
import { at, client, config, MONDAY_8AM } from './helpers/fixtures.js';

process.env.LOG_LEVEL = 'error';

async function setup(sendMessage) {
  const repository = new MemoryRepository();
  const clock = { now: MONDAY_8AM };
  const bookingService = new BookingService({ config, repository, clock: () => clock.now });
  await bookingService.createBooking({ serviceId: 'cut', date: '2026-12-15', time: '10:00', client });
  const reminders = startReminders({ api: { sendMessage }, bookingService, config });
  return { repository, clock, reminders };
}

test('планировщик отправляет напоминание и сохраняет факт отправки', async () => {
  const sent = [];
  const { repository, clock, reminders } = await setup(async (chatId, text) => sent.push({ chatId, text }));
  try {
    clock.now = at('2026-12-14T10:00');
    await reminders.tick();
    await reminders.tick(); // повторный проход ничего не шлёт
    assert.equal(sent.length, 1);
    assert.equal(sent[0].chatId, client.chatId);
    assert.match(sent[0].text, /завтра/);
    assert.deepEqual(repository.bookings[0].remindersSent, [24]);
  } finally {
    reminders.stop();
  }
});

test('если клиент заблокировал бота, напоминание помечается и не повторяется', async () => {
  let attempts = 0;
  const blocked = async () => {
    attempts++;
    throw new GrammyError('Forbidden', { ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }, 'sendMessage', {});
  };
  const { repository, clock, reminders } = await setup(blocked);
  try {
    clock.now = at('2026-12-15T08:00');
    await reminders.tick();
    await reminders.tick();
    assert.equal(attempts, 1);
    assert.deepEqual(repository.bookings[0].remindersSent, [24, 2]);
  } finally {
    reminders.stop();
  }
});

test('временная ошибка сети: напоминание будет повторено на следующем проходе', async () => {
  let fail = true;
  const sent = [];
  const flaky = async (chatId, text) => {
    if (fail) {
      fail = false;
      throw new Error('ETIMEDOUT');
    }
    sent.push(text);
  };
  const { clock, reminders } = await setup(flaky);
  try {
    clock.now = at('2026-12-15T08:00');
    await reminders.tick();
    await reminders.tick();
    assert.equal(sent.length, 1);
  } finally {
    reminders.stop();
  }
});
