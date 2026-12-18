import { randomBytes } from 'node:crypto';
import { findService } from '../config/index.js';
import { Mutex } from '../utils/mutex.js';
import { Errors } from '../utils/errors.js';
import { bookingStart, DATE_FMT, isValidDate, isValidTime, nowIn } from '../utils/time.js';
import { getAvailableDates, getFreeSlots, isSlotFree } from './slots.js';

const newId = () => randomBytes(4).toString('hex'); // 8 символов, коротко для callback_data

/**
 * Бизнес-логика записи. Не знает ни про Telegram, ни про Google:
 * хранилище передаётся через интерфейс repository (см. sheetsRepository.js).
 */
export class BookingService {
  #writeLock = new Mutex();

  /**
   * @param {object} deps
   * @param {object} deps.config
   * @param {object} deps.repository
   * @param {() => import('luxon').DateTime} [deps.clock] источник «сейчас» (подменяется в тестах)
   */
  constructor({ config, repository, clock }) {
    this.config = config;
    this.repo = repository;
    this.clock = clock ?? (() => nowIn(config.timezone));
  }

  now() {
    return this.clock().setZone(this.config.timezone);
  }

  service(serviceId) {
    const service = findService(this.config, serviceId);
    if (!service) throw Errors.unknownService();
    return service;
  }

  async #slotParams(duration, date, excludeBookingId) {
    const [bookings, closedDays] = await Promise.all([this.repo.listBookings(), this.repo.listClosedDays()]);
    return { config: this.config, date, duration, bookings, closedDays, now: this.now(), excludeBookingId };
  }

  async availableDates(serviceId, { excludeBookingId } = {}) {
    const { durationMinutes } = this.service(serviceId);
    return getAvailableDates(await this.#slotParams(durationMinutes, undefined, excludeBookingId));
  }

  async freeSlots(serviceId, date, { excludeBookingId } = {}) {
    const { durationMinutes } = this.service(serviceId);
    if (!isValidDate(date)) throw Errors.invalidSlot();
    return getFreeSlots(await this.#slotParams(durationMinutes, date, excludeBookingId));
  }

  /** Повторная проверка слота прямо перед записью — защита от гонок и «старых» кнопок. */
  async #assertSlotFree(duration, date, time, excludeBookingId) {
    if (!isValidDate(date) || !isValidTime(time)) throw Errors.invalidSlot();
    const params = await this.#slotParams(duration, date, excludeBookingId);
    if (params.closedDays.includes(date)) throw Errors.dayClosed();
    if (!isSlotFree(params, time)) throw Errors.slotTaken();
  }

  /** Напоминания, время которых уже наступило на момент записи, сразу помечаем как ненужные. */
  #initialReminders(date, time) {
    const start = bookingStart({ date, time }, this.config.timezone);
    const hoursLeft = start.diff(this.now(), 'hours').hours;
    return this.config.reminders.hoursBefore.filter((h) => hoursLeft <= h);
  }

  /**
   * Создаёт запись. Повторное нажатие «Подтвердить» не создаёт дубликат:
   * если у клиента уже есть такая же активная запись, возвращаем её с duplicate=true.
   */
  async createBooking({ serviceId, date, time, client }) {
    const service = this.service(serviceId);
    return this.#writeLock.run(async () => {
      const existing = (await this.repo.listBookings()).find(
        (b) =>
          b.status === 'active' &&
          b.chatId === client.chatId &&
          b.serviceId === serviceId &&
          b.date === date &&
          b.time === time,
      );
      if (existing) return { booking: existing, duplicate: true };

      await this.#assertSlotFree(service.durationMinutes, date, time);

      const booking = {
        id: newId(),
        createdAt: this.now().toISO({ suppressMilliseconds: true }),
        status: 'active',
        serviceId: service.id,
        serviceName: service.name,
        date,
        time,
        duration: service.durationMinutes,
        clientName: client.name,
        username: client.username ?? '',
        chatId: client.chatId,
        remindersSent: this.#initialReminders(date, time),
      };
      await this.repo.addBooking(booking);
      return { booking, duplicate: false };
    });
  }

  /** Находит запись клиента и проверяет, что её ещё можно менять. */
  async #ownBooking(bookingId, chatId) {
    const booking = (await this.repo.listBookings()).find((b) => b.id === bookingId && b.chatId === chatId);
    if (!booking) throw Errors.notFound();
    if (booking.status !== 'active') throw Errors.alreadyCancelled();
    const minutesLeft = bookingStart(booking, this.config.timezone).diff(this.now(), 'minutes').minutes;
    if (minutesLeft <= 0) throw Errors.inPast();
    if (minutesLeft < this.config.cancelDeadlineMinutes) throw Errors.tooLate(this.config.cancelDeadlineMinutes);
    return booking;
  }

  async getBooking(bookingId, chatId) {
    const booking = (await this.repo.listBookings()).find((b) => b.id === bookingId && b.chatId === chatId);
    if (!booking) throw Errors.notFound();
    return booking;
  }

  /** Проверка без изменений — чтобы показать ошибку до того, как клиент начнёт выбирать новое время. */
  async assertCanModify(bookingId, chatId) {
    return this.#ownBooking(bookingId, chatId);
  }

  async cancelBooking(bookingId, chatId) {
    return this.#writeLock.run(async () => {
      const booking = await this.#ownBooking(bookingId, chatId);
      return this.repo.updateBooking(booking.id, { status: 'cancelled' });
    });
  }

  async rescheduleBooking(bookingId, chatId, date, time) {
    return this.#writeLock.run(async () => {
      const booking = await this.#ownBooking(bookingId, chatId);
      if (booking.date === date && booking.time === time) return { booking, previous: booking, unchanged: true };
      await this.#assertSlotFree(booking.duration, date, time, booking.id);
      const updated = await this.repo.updateBooking(booking.id, {
        date,
        time,
        remindersSent: this.#initialReminders(date, time),
      });
      return { booking: updated, previous: booking, unchanged: false };
    });
  }

  /** Будущие активные записи клиента, по времени. */
  async upcomingForClient(chatId) {
    const now = this.now();
    return (await this.repo.listBookings())
      .filter((b) => b.chatId === chatId && b.status === 'active' && bookingStart(b, this.config.timezone) > now)
      .sort(byStart);
  }

  async bookingsOn(date) {
    return (await this.repo.listBookings()).filter((b) => b.status === 'active' && b.date === date).sort(byStart);
  }

  today() {
    return this.now().toFormat(DATE_FMT);
  }

  // ---------- Закрытые дни ----------

  async closedDays() {
    const today = this.today();
    return (await this.repo.listClosedDays()).filter((d) => d >= today).sort();
  }

  async closeDay(date, adminId) {
    if (!isValidDate(date)) throw Errors.invalidSlot();
    return this.#writeLock.run(async () => {
      const already = (await this.repo.listClosedDays()).includes(date);
      if (!already) await this.repo.addClosedDay(date, adminId);
      return { alreadyClosed: already, bookings: await this.bookingsOn(date) };
    });
  }

  async openDay(date) {
    if (!isValidDate(date)) throw Errors.invalidSlot();
    return this.#writeLock.run(async () => {
      const wasClosed = (await this.repo.listClosedDays()).includes(date);
      if (wasClosed) await this.repo.removeClosedDay(date);
      return { wasClosed };
    });
  }

  // ---------- Напоминания ----------

  /**
   * Записи, которым пора отправить напоминание. Если бот был выключен и «проспал»
   * 24-часовое окно, отправляется только ближайшее актуальное напоминание (2 ч),
   * а пропущенные помечаются отправленными — клиент не получит два сообщения подряд.
   */
  async dueReminders() {
    const now = this.now();
    const due = [];
    for (const b of await this.repo.listBookings()) {
      if (b.status !== 'active') continue;
      const hoursLeft = bookingStart(b, this.config.timezone).diff(now, 'hours').hours;
      if (hoursLeft <= 0) continue;
      const pending = this.config.reminders.hoursBefore.filter((h) => hoursLeft <= h && !b.remindersSent.includes(h));
      if (pending.length === 0) continue;
      due.push({ booking: b, hours: Math.min(...pending), markAsSent: pending });
    }
    return due;
  }

  async markReminded(booking, hoursList) {
    // Патч-функция получает свежую версию строки: если запись успели перенести, не затираем изменения.
    return this.#writeLock.run(() =>
      this.repo.updateBooking(booking.id, (current) => ({
        remindersSent: [...new Set([...current.remindersSent, ...hoursList])].sort((a, b) => b - a),
      })),
    );
  }
}

function byStart(a, b) {
  return `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`);
}
