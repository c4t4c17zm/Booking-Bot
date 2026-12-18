import { auth as googleAuth, sheets as sheetsApi } from '@googleapis/sheets';
import { withRetry } from '../utils/retry.js';
import { logger } from '../utils/logger.js';

const BOOKINGS_SHEET = 'Записи';
const CLOSED_SHEET = 'Закрытые дни';

const BOOKING_HEADERS = [
  'ID',
  'Создано',
  'Статус',
  'Код услуги',
  'Услуга',
  'Дата',
  'Время',
  'Длительность, мин',
  'Клиент',
  'Username',
  'Chat ID',
  'Отправлены напоминания, ч',
  'Изменено',
];
const CLOSED_HEADERS = ['Дата', 'Закрыл (Telegram ID)', 'Когда'];

// В таблице статусы хранятся по-русски, чтобы админу было удобно читать.
const STATUS_TO_SHEET = { active: 'активна', cancelled: 'отменена' };
const STATUS_FROM_SHEET = Object.fromEntries(Object.entries(STATUS_TO_SHEET).map(([k, v]) => [v, k]));

const lastCol = (headers) => String.fromCharCode(64 + headers.length);
const BOOKINGS_RANGE = `'${BOOKINGS_SHEET}'!A2:${lastCol(BOOKING_HEADERS)}`;
const CLOSED_RANGE = `'${CLOSED_SHEET}'!A2:${lastCol(CLOSED_HEADERS)}`;

export function rowToBooking(row, rowNumber) {
  const [id, createdAt, status, serviceId, serviceName, date, time, duration, clientName, username, chatId, sent] = row;
  return {
    row: rowNumber,
    id: String(id ?? ''),
    createdAt: createdAt ?? '',
    status: STATUS_FROM_SHEET[status] ?? status ?? '',
    serviceId: serviceId ?? '',
    serviceName: serviceName ?? '',
    date: date ?? '',
    time: time ?? '',
    duration: Number(duration) || 0,
    clientName: clientName ?? '',
    username: username ?? '',
    chatId: Number(chatId) || 0,
    remindersSent: String(sent ?? '')
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => n > 0),
  };
}

export function bookingToRow(b) {
  return [
    b.id,
    b.createdAt,
    STATUS_TO_SHEET[b.status] ?? b.status,
    b.serviceId,
    b.serviceName,
    b.date,
    b.time,
    b.duration,
    b.clientName,
    b.username ? `@${b.username.replace(/^@/, '')}` : '',
    String(b.chatId),
    b.remindersSent.join(','),
    new Date().toISOString(),
  ];
}

/**
 * Хранилище записей в Google Таблице.
 * Лист «Записи» — одна строка на запись (строки не удаляются, отмена = смена статуса).
 * Лист «Закрытые дни» — даты, на которые админ закрыл запись.
 */
export class SheetsRepository {
  #cache = { bookings: null, closed: null, at: 0 };

  constructor({ spreadsheetId, email, privateKey, cacheTtlMs = 15_000 }) {
    this.spreadsheetId = spreadsheetId;
    this.cacheTtlMs = cacheTtlMs;
    const client = new googleAuth.JWT({
      email,
      key: privateKey,
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });
    this.api = sheetsApi({ version: 'v4', auth: client });
    this.sheetIds = {};
  }

  #call(label, fn) {
    return withRetry(fn, { label: `Google Sheets: ${label}` });
  }

  /** Создаёт недостающие листы и заголовки. Безопасно вызывать при каждом запуске. */
  async init() {
    const { data } = await this.#call('чтение таблицы', () =>
      this.api.spreadsheets.get({ spreadsheetId: this.spreadsheetId, fields: 'sheets.properties' }),
    );
    const existing = new Map(data.sheets.map((s) => [s.properties.title, s.properties.sheetId]));

    const missing = [BOOKINGS_SHEET, CLOSED_SHEET].filter((t) => !existing.has(t));
    if (missing.length) {
      const res = await this.#call('создание листов', () =>
        this.api.spreadsheets.batchUpdate({
          spreadsheetId: this.spreadsheetId,
          requestBody: {
            requests: missing.map((title) => ({
              addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } },
            })),
          },
        }),
      );
      for (const reply of res.data.replies) {
        existing.set(reply.addSheet.properties.title, reply.addSheet.properties.sheetId);
      }
      logger.info(`Созданы листы: ${missing.join(', ')}`);
    }
    this.sheetIds = { bookings: existing.get(BOOKINGS_SHEET), closed: existing.get(CLOSED_SHEET) };

    await this.#call('запись заголовков', () =>
      this.api.spreadsheets.values.batchUpdate({
        spreadsheetId: this.spreadsheetId,
        requestBody: {
          valueInputOption: 'RAW',
          data: [
            { range: `'${BOOKINGS_SHEET}'!A1`, values: [BOOKING_HEADERS] },
            { range: `'${CLOSED_SHEET}'!A1`, values: [CLOSED_HEADERS] },
          ],
        },
      }),
    );
  }

  invalidate() {
    this.#cache = { bookings: null, closed: null, at: 0 };
  }

  async #load(force = false) {
    if (!force && this.#cache.bookings && Date.now() - this.#cache.at < this.cacheTtlMs) return this.#cache;
    const { data } = await this.#call('чтение записей', () =>
      this.api.spreadsheets.values.batchGet({
        spreadsheetId: this.spreadsheetId,
        ranges: [BOOKINGS_RANGE, CLOSED_RANGE],
        valueRenderOption: 'UNFORMATTED_VALUE',
      }),
    );
    const [bookingRows = [], closedRows = []] = data.valueRanges.map((r) => r.values ?? []);
    this.#cache = {
      bookings: bookingRows.map((row, i) => rowToBooking(row, i + 2)).filter((b) => b.id),
      closed: closedRows.map(([date], i) => ({ date: String(date ?? ''), row: i + 2 })).filter((d) => d.date),
      at: Date.now(),
    };
    return this.#cache;
  }

  async listBookings() {
    return (await this.#load()).bookings;
  }

  async listClosedDays() {
    return (await this.#load()).closed.map((d) => d.date);
  }

  async addBooking(booking) {
    await this.#call('добавление записи', () =>
      this.api.spreadsheets.values.append({
        spreadsheetId: this.spreadsheetId,
        range: `'${BOOKINGS_SHEET}'!A:A`,
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
        requestBody: { values: [bookingToRow(booking)] },
      }),
    );
    this.invalidate();
  }

  /**
   * Обновляет запись по ID. Строка ищется по свежим данным (без кеша), поэтому
   * ручные правки таблицы (сортировка, новые строки) не ломают обновление.
   * @param {string} id
   * @param {object|((current: object) => object)} patch
   */
  async updateBooking(id, patch) {
    const { bookings } = await this.#load(true);
    const current = bookings.find((b) => b.id === id);
    if (!current) throw new Error(`Запись ${id} не найдена в таблице`);
    const updated = { ...current, ...(typeof patch === 'function' ? patch(current) : patch) };
    const end = lastCol(BOOKING_HEADERS);
    await this.#call('обновление записи', () =>
      this.api.spreadsheets.values.update({
        spreadsheetId: this.spreadsheetId,
        range: `'${BOOKINGS_SHEET}'!A${current.row}:${end}${current.row}`,
        valueInputOption: 'RAW',
        requestBody: { values: [bookingToRow(updated)] },
      }),
    );
    this.invalidate();
    return updated;
  }

  async addClosedDay(date, adminId) {
    await this.#call('закрытие дня', () =>
      this.api.spreadsheets.values.append({
        spreadsheetId: this.spreadsheetId,
        range: `'${CLOSED_SHEET}'!A:A`,
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
        requestBody: { values: [[date, String(adminId), new Date().toISOString()]] },
      }),
    );
    this.invalidate();
  }

  async removeClosedDay(date) {
    const { closed } = await this.#load(true);
    // Удаляем снизу вверх, чтобы номера строк не сдвигались.
    const rows = closed.filter((d) => d.date === date).map((d) => d.row).sort((a, b) => b - a);
    if (rows.length === 0) return;
    await this.#call('открытие дня', () =>
      this.api.spreadsheets.batchUpdate({
        spreadsheetId: this.spreadsheetId,
        requestBody: {
          requests: rows.map((row) => ({
            deleteDimension: {
              range: { sheetId: this.sheetIds.closed, dimension: 'ROWS', startIndex: row - 1, endIndex: row },
            },
          })),
        },
      }),
    );
    this.invalidate();
  }
}
