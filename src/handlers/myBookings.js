import { Composer, InlineKeyboard } from 'grammy';
import {
  BTN_MY,
  confirmKeyboard,
  datesKeyboard,
  manageBookingKeyboard,
  myBookingsKeyboard,
  timesKeyboard,
} from '../keyboards/index.js';
import { adminCancelled, adminRescheduled, bookingCard } from '../texts.js';
import { humanDate, unpackDate, unpackTime } from '../utils/time.js';
import { RE, render } from './helpers.js';

/** «Мои записи»: просмотр, отмена и перенос. */
export function myBookingsHandlers({ bookingService, config, notifier }) {
  const c = new Composer();
  const tz = config.timezone;

  async function showList(ctx, note = '') {
    const list = await bookingService.upcomingForClient(ctx.from.id);
    if (list.length === 0) {
      return render(
        ctx,
        `${note}У вас нет предстоящих записей.`,
        new InlineKeyboard().text('📅 Записаться', 'bk:svc'),
      );
    }
    return render(ctx, `${note}📋 <b>Ваши записи</b>\nВыберите запись, чтобы перенести или отменить её:`, myBookingsKeyboard(list, tz));
  }

  async function showReschedDates(ctx, bookingId, note = '') {
    const booking = await bookingService.assertCanModify(bookingId, ctx.from.id);
    const dates = await bookingService.availableDates(booking.serviceId, { excludeBookingId: booking.id });
    if (dates.length === 0) {
      return render(ctx, `${note}Свободных дат для переноса пока нет 😔`, manageBookingKeyboard(booking.id));
    }
    return render(
      ctx,
      `${note}🔁 <b>Перенос записи</b>\nСейчас: ${humanDate(booking.date, tz)}, ${booking.time}\n\n📅 Выберите новую дату:`,
      datesKeyboard(dates, tz, `my:rd:${booking.id}`, `my:v:${booking.id}`),
    );
  }

  async function showReschedTimes(ctx, bookingId, date, note = '') {
    const booking = await bookingService.assertCanModify(bookingId, ctx.from.id);
    const times = await bookingService.freeSlots(booking.serviceId, date, { excludeBookingId: booking.id });
    if (times.length === 0) {
      return showReschedDates(ctx, bookingId, `На ${humanDate(date, tz)} свободного времени не осталось.\n\n`);
    }
    return render(
      ctx,
      `${note}🔁 <b>Перенос:</b> ${humanDate(date, tz)}\n\n🕒 Выберите новое время:`,
      timesKeyboard(times, `my:rt:${booking.id}`, date, `my:r:${booking.id}`),
    );
  }

  c.command('my', (ctx) => showList(ctx));
  c.hears(BTN_MY, (ctx) => showList(ctx));
  c.callbackQuery('my:list', (ctx) => showList(ctx));

  // Карточка записи
  c.callbackQuery(new RegExp(`^my:v:${RE.id}$`), async (ctx) => {
    const booking = await bookingService.getBooking(ctx.match[1], ctx.from.id);
    if (booking.status !== 'active') {
      return render(ctx, `${bookingCard(booking, config)}\n\n<i>Запись отменена.</i>`, new InlineKeyboard().text('« К списку', 'my:list'));
    }
    return render(ctx, bookingCard(booking, config, { title: 'Ваша запись' }), manageBookingKeyboard(booking.id));
  });

  // Отмена: сначала подтверждение, затем действие
  c.callbackQuery(new RegExp(`^my:c:${RE.id}$`), async (ctx) => {
    const booking = await bookingService.assertCanModify(ctx.match[1], ctx.from.id);
    return render(
      ctx,
      `${bookingCard(booking, config, { title: 'Отменить эту запись?' })}`,
      new InlineKeyboard().text('❌ Да, отменить', `my:cy:${booking.id}`).text('« Нет', `my:v:${booking.id}`),
    );
  });

  c.callbackQuery(new RegExp(`^my:cy:${RE.id}$`), async (ctx) => {
    const booking = await bookingService.cancelBooking(ctx.match[1], ctx.from.id);
    await ctx.answerCallbackQuery({ text: 'Запись отменена' });
    await showList(ctx, `❌ Запись на ${humanDate(booking.date, tz)}, ${booking.time} отменена.\n\n`);
    await notifier.toAdmins(adminCancelled(booking, config));
  });

  // Перенос: дата → время → подтверждение
  c.callbackQuery(new RegExp(`^my:r:${RE.id}$`), (ctx) => showReschedDates(ctx, ctx.match[1]));

  c.callbackQuery(new RegExp(`^my:rd:${RE.id}:${RE.date}$`), (ctx) =>
    showReschedTimes(ctx, ctx.match[1], unpackDate(ctx.match[2])),
  );

  c.callbackQuery(new RegExp(`^my:rt:${RE.id}:${RE.date}:${RE.time}$`), async (ctx) => {
    const [, id, d, t] = ctx.match;
    const booking = await bookingService.assertCanModify(id, ctx.from.id);
    const preview = { ...booking, date: unpackDate(d), time: unpackTime(t) };
    return render(
      ctx,
      `Было: ${humanDate(booking.date, tz)}, ${booking.time}\n\n${bookingCard(preview, config, { title: 'Перенести на:' })}`,
      confirmKeyboard(`my:ry:${id}:${d}:${t}`, `my:rd:${id}:${d}`),
    );
  });

  c.callbackQuery(new RegExp(`^my:ry:${RE.id}:${RE.date}:${RE.time}$`), async (ctx) => {
    const [, id, d, t] = ctx.match;
    const date = unpackDate(d);
    let result;
    try {
      result = await bookingService.rescheduleBooking(id, ctx.from.id, date, unpackTime(t));
    } catch (err) {
      if (['SLOT_TAKEN', 'INVALID_SLOT', 'DAY_CLOSED'].includes(err.code)) {
        await ctx.answerCallbackQuery({ text: err.userMessage, show_alert: true });
        return showReschedTimes(ctx, id, date);
      }
      throw err;
    }

    const { booking, previous, unchanged } = result;
    await ctx.answerCallbackQuery({ text: unchanged ? 'Запись уже на это время 👌' : 'Запись перенесена ✅' });
    await render(
      ctx,
      bookingCard(booking, config, { title: '✅ Запись перенесена' }),
      new InlineKeyboard().text('📋 Мои записи', 'my:list'),
    );
    if (!unchanged) await notifier.toAdmins(adminRescheduled(previous, booking, config));
  });

  return c;
}
