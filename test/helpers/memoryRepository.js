/** Хранилище в памяти с тем же интерфейсом, что и SheetsRepository. */
export class MemoryRepository {
  constructor({ bookings = [], closedDays = [] } = {}) {
    this.bookings = bookings.map((b) => ({ remindersSent: [], ...b }));
    this.closed = [...closedDays];
  }
  async listBookings() {
    return this.bookings.map((b) => ({ ...b, remindersSent: [...b.remindersSent] }));
  }
  async listClosedDays() {
    return [...this.closed];
  }
  async addBooking(b) {
    this.bookings.push({ ...b });
  }
  async updateBooking(id, patch) {
    const i = this.bookings.findIndex((b) => b.id === id);
    if (i < 0) throw new Error('not found');
    const current = this.bookings[i];
    this.bookings[i] = { ...current, ...(typeof patch === 'function' ? patch(current) : patch) };
    return { ...this.bookings[i] };
  }
  async addClosedDay(date) {
    this.closed.push(date);
  }
  async removeClosedDay(date) {
    this.closed = this.closed.filter((d) => d !== date);
  }
}
