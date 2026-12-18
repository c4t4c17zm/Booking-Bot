import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBot } from '../src/bot.js';
import { BookingService } from '../src/services/bookingService.js';
import { MemoryRepository } from './helpers/memoryRepository.js';
import { at, config, MONDAY_8AM } from './helpers/fixtures.js';

const ADMIN = 9000;
const USER = { id: 1001, is_bot: false, first_name: 'Анна', username: 'anna' };

/** Бот с фейковым Telegram API: все исходящие вызовы складываются в массив. */
function harness({ now = MONDAY_8AM } = {}) {
  const repository = new MemoryRepository();
  const clock = { now };
  const bookingService = new BookingService({ config, repository, clock: () => clock.now });
  const bot = createBot({
    token: 'test',
    adminIds: [ADMIN],
    config,
    bookingService,
    botConfig: { botInfo: { id: 1, is_bot: true, first_name: 'Bot', username: 'test_bot' } },
  });
  const calls = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload });
    const result = method.startsWith('send') || method.startsWith('edit') ? { message_id: 1, date: 0, chat: { id: payload.chat_id, type: 'private' } } : true;
    return { ok: true, result };
  });

  let updateId = 0;
  const chat = (from) => ({ id: from.id, type: 'private', first_name: from.first_name });
  const message = (text, from = USER) => {
    const entities = text.startsWith('/') ? [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] : undefined;
    return bot.handleUpdate({
      update_id: ++updateId,
      message: { message_id: updateId, date: 0, chat: chat(from), from, text, entities },
    });
  };
  const press = (data, from = USER) =>
    bot.handleUpdate({
      update_id: ++updateId,
      callback_query: {
        id: String(updateId),
        from,
        chat_instance: 'x',
        data,
        message: { message_id: 1, date: 0, chat: chat(from), from: { id: 1, is_bot: true, first_name: 'Bot' }, text: '…' },
      },
    });
  const last = (method) => calls.filter((c) => c.method === method).at(-1)?.payload;
  const buttons = (payload) => payload?.reply_markup?.inline_keyboard?.flat() ?? [];
  return { bot, repository, clock, calls, message, press, last, buttons };
}

test('полный сценарий записи кнопками + уведомление админа', async () => {
  const h = harness();
  await h.message('/book');
  assert.match(h.last('sendMessage').text, /Выберите услугу/);

  await h.press('bk:s:cut');
  const dates = h.buttons(h.last('editMessageText')).map((b) => b.callback_data);
  assert.ok(dates.includes('bk:d:cut:20261215'));

  await h.press('bk:d:cut:20261215');
  const times = h.buttons(h.last('editMessageText')).map((b) => b.text);
  assert.ok(times.includes('10:00'));

  await h.press('bk:t:cut:20261215:1000');
  assert.match(h.last('editMessageText').text, /Проверьте запись/);

  await h.press('bk:ok:cut:20261215:1000');
  assert.match(h.last('editMessageText').text, /Вы записаны/);
  assert.equal(h.repository.bookings.length, 1);

  const adminMsg = h.calls.find((c) => c.method === 'sendMessage' && c.payload.chat_id === ADMIN);
  assert.match(adminMsg.payload.text, /Новая запись/);

  // Слот исчез из выбора
  await h.press('bk:d:cut:20261215');
  assert.ok(!h.buttons(h.last('editMessageText')).some((b) => b.text === '10:00'));
});

test('повторное нажатие «Подтвердить» не дублирует запись и уведомление', async () => {
  const h = harness();
  await h.press('bk:ok:cut:20261215:1000');
  await h.press('bk:ok:cut:20261215:1000');
  assert.equal(h.repository.bookings.length, 1);
  assert.equal(h.calls.filter((c) => c.payload.chat_id === ADMIN).length, 1);
  assert.match(h.last('answerCallbackQuery').text, /уже записаны/);
});

test('одновременные нажатия: второе отбрасывается, пока идёт первое', async () => {
  const h = harness();
  await Promise.all([h.press('bk:ok:cut:20261215:1000'), h.press('bk:ok:cut:20261215:1000')]);
  assert.equal(h.repository.bookings.length, 1);
  const answers = h.calls.filter((c) => c.method === 'answerCallbackQuery').map((c) => c.payload.text);
  assert.ok(answers.some((t) => /предыдущее нажатие/.test(t)));
});

test('слот заняли другим клиентом — показывается alert и свежий список времени', async () => {
  const h = harness();
  const other = { id: 2002, is_bot: false, first_name: 'Борис' };
  await h.press('bk:ok:cut:20261215:1000', other);
  await h.press('bk:ok:cut:20261215:1000');
  const alert = h.calls.filter((c) => c.method === 'answerCallbackQuery').at(-1).payload;
  assert.equal(alert.show_alert, true);
  assert.match(alert.text, /заняли/);
  assert.match(h.last('editMessageText').text, /Свободное время/);
});

test('отмена записи и повторная отмена', async () => {
  const h = harness();
  await h.press('bk:ok:cut:20261215:1000');
  const { id } = h.repository.bookings[0];
  await h.press(`my:cy:${id}`);
  assert.equal(h.repository.bookings[0].status, 'cancelled');
  assert.ok(h.calls.some((c) => c.payload.chat_id === ADMIN && /отменил/.test(c.payload.text)));
  await h.press(`my:cy:${id}`);
  assert.match(h.last('answerCallbackQuery').text, /уже отменена/);
});

test('перенос записи', async () => {
  const h = harness();
  await h.press('bk:ok:cut:20261215:1000');
  const { id } = h.repository.bookings[0];
  await h.press(`my:r:${id}`);
  await h.press(`my:rd:${id}:20261217`);
  await h.press(`my:rt:${id}:20261217:1100`);
  await h.press(`my:ry:${id}:20261217:1100`);
  assert.equal(h.repository.bookings[0].date, '2026-12-17');
  assert.equal(h.repository.bookings[0].time, '11:00');
  assert.ok(h.calls.some((c) => c.payload.chat_id === ADMIN && /перенесена/.test(c.payload.text)));
});

test('админ: /today, закрытие дня кнопкой; обычный клиент команды не видит', async () => {
  const h = harness({ now: at('2026-12-15T07:00') });
  await h.press('bk:ok:cut:20261215:1000');
  const admin = { id: ADMIN, is_bot: false, first_name: 'Админ' };

  await h.message('/today', admin);
  assert.match(h.last('sendMessage').text, /10:00.*Стрижка/s);

  await h.message('/close 17.12.2026', admin);
  assert.deepEqual(h.repository.closed, ['2026-12-17']);
  await h.press('adm:cl:20261217', admin); // повторное нажатие
  assert.deepEqual(h.repository.closed, ['2026-12-17']);

  const before = h.calls.length;
  await h.message('/today'); // не админ
  assert.equal(h.calls.length, before);

  await h.press('adm:op:20261217', USER); // не админ жмёт админскую кнопку
  assert.match(h.last('answerCallbackQuery').text, /устарела/);
  assert.deepEqual(h.repository.closed, ['2026-12-17']);
});

test('мусорная callback_data не роняет бота', async () => {
  const h = harness();
  await h.press('bk:s:unknown');
  assert.match(h.last('answerCallbackQuery').text, /услуги больше нет/);
  await h.press('totally-random');
  assert.match(h.last('answerCallbackQuery').text, /устарела/);
});

test('непредвиденная ошибка хранилища: пользователь получает сообщение, бот живёт', async () => {
  const h = harness();
  h.repository.listBookings = async () => {
    throw new Error('Google недоступен');
  };
  // handleUpdate пробрасывает ошибку дальше (при polling её ловит bot.catch → errorHandler),
  // но interactionGuard уже успел показать пользователю понятное сообщение.
  await assert.rejects(h.press('bk:s:cut'), /Google недоступен/);
  assert.match(h.last('answerCallbackQuery').text, /что-то пошло не так/i);
  assert.equal(h.last('answerCallbackQuery').show_alert, true);
});
