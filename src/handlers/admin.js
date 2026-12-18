import { Composer, InlineKeyboard } from 'grammy';
import { DateTime } from 'luxon';
import { dayAgenda } from '../texts.js';
import { escapeHtml } from '../utils/errors.js';
import { DATE_FMT, humanDate, isValidDate, packDate, shortDate, unpackDate } from '../utils/time.js';
import { workingHoursFor } from '../services/slots.js';
import { RE, render } from './helpers.js';

/** Команды администратора. Доступны только Telegram ID из ADMIN_IDS. */
export function adminHandlers({ bookingService, config, isAdmin }) {
  const root = new Composer();
  const c = root.filter((ctx) => isAdmin(ctx.from?.id));
  const tz = config.timezone;

  /** Принимает ГГГГ-ММ-ДД, ДД.ММ.ГГГГ или ДД.ММ (текущий год). */
  function parseDateArg(arg) {
    const s = arg.trim();
    if (!s) return null;
    if (isValidDate(s)) return s;
    for (const f of ['dd.MM.yyyy', 'd.M.yyyy', 'dd.MM', 'd.M']) {
      const dt = DateTime.fromFormat(s, f, { zone: tz });
      if (dt.isValid) return dt.toFormat(DATE_FMT);
    }
    return undefined;
  }

  async function sendAgenda(ctx, date) {
    const [bookings, closed] = await Promise.all([bookingService.bookingsOn(date), bookingService.closedDays()]);
    return ctx.reply(dayAgenda(date, bookings, config, { closed: closed.includes(date) }), { parse_mode: 'HTML' });
  }

  async function closeDay(ctx, date) {
    const { alreadyClosed, bookings } = await bookingService.closeDay(date, ctx.from.id);
    let text = alreadyClosed
      ? `🔒 ${humanDate(date, tz)} уже закрыт для записи.`
      : `🔒 ${humanDate(date, tz)} закрыт: клиенты больше не увидят этот день.`;
    if (bookings.length > 0) {
      text +=
        `\n\n⚠️ На этот день уже есть записи (${bookings.length}). Они не отменены — свяжитесь с клиентами:\n` +
        bookings.map((b) => `• ${b.time} — ${escapeHtml(b.clientName)}, ${escapeHtml(b.serviceName)}`).join('\n');
    }
    const kb = new InlineKeyboard().text('🔓 Открыть обратно', `adm:op:${packDate(date)}`);
    return render(ctx, text, kb);
  }

  async function openDay(ctx, date) {
    const { wasClosed } = await bookingService.openDay(date);
    return render(
      ctx,
      wasClosed ? `🔓 ${humanDate(date, tz)} снова открыт для записи.` : `${humanDate(date, tz)} и так открыт.`,
    );
  }

  c.command('today', (ctx) => sendAgenda(ctx, bookingService.today()));

  c.command('day', (ctx) => {
    const date = parseDateArg(ctx.match);
    if (!date) return ctx.reply('Укажите дату: /day ГГГГ-ММ-ДД или /day 15.03');
    return sendAgenda(ctx, date);
  });

  c.command('close', async (ctx) => {
    const date = parseDateArg(ctx.match);
    if (date === undefined) return ctx.reply('Не понял дату. Пример: /close ГГГГ-ММ-ДД или /close 15.03');
    if (date) return closeDay(ctx, date);

    // Без аргумента — показываем ближайшие рабочие дни кнопками.
    const closed = await bookingService.closedDays();
    const today = bookingService.now().startOf('day');
    const kb = new InlineKeyboard();
    let count = 0;
    for (let i = 0; i < config.bookingDaysAhead; i++) {
      const d = today.plus({ days: i }).toFormat(DATE_FMT);
      if (closed.includes(d) || !workingHoursFor(config, d)) continue;
      kb.text(shortDate(d, tz), `adm:cl:${packDate(d)}`);
      if (++count % 3 === 0) kb.row();
    }
    if (count === 0) return ctx.reply('Нет рабочих дней, которые можно закрыть.');
    return ctx.reply('🔒 Какой день закрыть для записи?', { reply_markup: kb });
  });

  c.command('open', async (ctx) => {
    const date = parseDateArg(ctx.match);
    if (date === undefined) return ctx.reply('Не понял дату. Пример: /open ГГГГ-ММ-ДД или /open 15.03');
    if (date) return openDay(ctx, date);
    return showClosed(ctx);
  });

  async function showClosed(ctx) {
    const closed = await bookingService.closedDays();
    if (closed.length === 0) return ctx.reply('Закрытых дней нет — запись открыта по графику из config.json.');
    const kb = new InlineKeyboard();
    closed.forEach((d) => kb.text(`🔓 ${shortDate(d, tz)}`, `adm:op:${packDate(d)}`).row());
    return ctx.reply('🔒 <b>Закрытые дни</b>\nНажмите, чтобы открыть день снова:', { parse_mode: 'HTML', reply_markup: kb });
  }

  c.command('closed', showClosed);

  c.callbackQuery(new RegExp(`^adm:cl:${RE.date}$`), (ctx) => closeDay(ctx, unpackDate(ctx.match[1])));
  c.callbackQuery(new RegExp(`^adm:op:${RE.date}$`), (ctx) => openDay(ctx, unpackDate(ctx.match[1])));

  return root;
}
