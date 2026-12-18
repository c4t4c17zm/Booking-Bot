import { Composer, InlineKeyboard } from 'grammy';
import {
  BTN_BOOK,
  confirmKeyboard,
  datesKeyboard,
  servicesKeyboard,
  timesKeyboard,
} from '../keyboards/index.js';
import { adminNewBooking, bookingCard, serviceLine } from '../texts.js';
import { escapeHtml } from '../utils/errors.js';
import { humanDate, unpackDate, unpackTime } from '../utils/time.js';
import { clientFromCtx, RE, render } from './helpers.js';

/**
 * Сценарий новой записи. Всё состояние живёт в callback_data
 * (bk:s:<услуга> → bk:d:<услуга>:<дата> → bk:t:…:<время> → bk:ok:…),
 * поэтому бот не теряет контекст после перезапуска, а «старые» кнопки
 * просто перепроверяются на актуальность.
 */
export function bookingHandlers({ bookingService, config, notifier }) {
  const c = new Composer();
  const tz = config.timezone;

  const showServices = (ctx) => render(ctx, '💇 <b>Выберите услугу:</b>', servicesKeyboard(config.services));

  async function showDates(ctx, serviceId, note = '') {
    const service = bookingService.service(serviceId);
    const dates = await bookingService.availableDates(serviceId);
    if (dates.length === 0) {
      return render(
        ctx,
        `${note}На ближайшие ${config.bookingDaysAhead} дн. свободных окон для «${escapeHtml(service.name)}» нет 😔`,
        new InlineKeyboard().text('« К услугам', 'bk:svc'),
      );
    }
    return render(
      ctx,
      `${note}<b>${escapeHtml(serviceLine(service))}</b>\n\n📅 Выберите дату:`,
      datesKeyboard(dates, tz, `bk:d:${serviceId}`, 'bk:svc'),
    );
  }

  async function showTimes(ctx, serviceId, date, note = '') {
    const service = bookingService.service(serviceId);
    const times = await bookingService.freeSlots(serviceId, date);
    if (times.length === 0) {
      return showDates(ctx, serviceId, `На ${humanDate(date, tz)} свободного времени уже не осталось.\n\n`);
    }
    return render(
      ctx,
      `${note}<b>${escapeHtml(service.name)}</b> · ${humanDate(date, tz)}\n\n🕒 Свободное время:`,
      timesKeyboard(times, `bk:t:${serviceId}`, date, `bk:s:${serviceId}`),
    );
  }

  c.command('book', showServices);
  c.hears(BTN_BOOK, showServices);
  c.callbackQuery('bk:svc', showServices);

  c.callbackQuery(new RegExp(`^bk:s:${RE.svc}$`), (ctx) => showDates(ctx, ctx.match[1]));

  c.callbackQuery(new RegExp(`^bk:d:${RE.svc}:${RE.date}$`), (ctx) =>
    showTimes(ctx, ctx.match[1], unpackDate(ctx.match[2])),
  );

  c.callbackQuery(new RegExp(`^bk:t:${RE.svc}:${RE.date}:${RE.time}$`), async (ctx) => {
    const [, serviceId, d, t] = ctx.match;
    const date = unpackDate(d);
    const time = unpackTime(t);
    const service = bookingService.service(serviceId);
    // Слот мог занять кто-то другой, пока клиент думал.
    if (!(await bookingService.freeSlots(serviceId, date)).includes(time)) {
      return showTimes(ctx, serviceId, date, '⚠️ Это время уже заняли, выберите другое.\n\n');
    }
    const preview = { serviceId, serviceName: service.name, date, time, duration: service.durationMinutes };
    return render(
      ctx,
      `${bookingCard(preview, config, { title: 'Проверьте запись:' })}`,
      confirmKeyboard(`bk:ok:${serviceId}:${d}:${t}`, `bk:d:${serviceId}:${d}`),
    );
  });

  c.callbackQuery(new RegExp(`^bk:ok:${RE.svc}:${RE.date}:${RE.time}$`), async (ctx) => {
    const [, serviceId, d, t] = ctx.match;
    const date = unpackDate(d);
    const time = unpackTime(t);

    let result;
    try {
      result = await bookingService.createBooking({ serviceId, date, time, client: clientFromCtx(ctx) });
    } catch (err) {
      if (err.code === 'SLOT_TAKEN' || err.code === 'INVALID_SLOT') {
        await ctx.answerCallbackQuery({ text: err.userMessage, show_alert: true });
        return showTimes(ctx, serviceId, date);
      }
      if (err.code === 'DAY_CLOSED') {
        await ctx.answerCallbackQuery({ text: err.userMessage, show_alert: true });
        return showDates(ctx, serviceId);
      }
      throw err;
    }

    const { booking, duplicate } = result;
    await ctx.answerCallbackQuery({ text: duplicate ? 'Вы уже записаны на это время 👌' : 'Готово! ✅' });
    await render(
      ctx,
      `${bookingCard(booking, config, { title: '✅ Вы записаны!' })}\n\n` +
        (config.reminders.hoursBefore.length
          ? `Я напомню о визите за ${config.reminders.hoursBefore.join(' и за ')} ч. `
          : '') +
        'Перенести или отменить запись можно в разделе «📋 Мои записи».',
      new InlineKeyboard().text('📋 Мои записи', 'my:list'),
    );
    if (!duplicate) await notifier.toAdmins(adminNewBooking(booking, config));
  });

  return c;
}

