/** Ожидаемая ошибка бизнес-логики: её текст можно показать пользователю. */
export class BookingError extends Error {
  constructor(code, userMessage) {
    super(userMessage);
    this.name = 'BookingError';
    this.code = code;
    this.userMessage = userMessage;
  }
}

export const Errors = {
  slotTaken: () => new BookingError('SLOT_TAKEN', 'Увы, это время только что заняли. Выберите другое 🙏'),
  dayClosed: () => new BookingError('DAY_CLOSED', 'На этот день запись закрыта. Выберите другую дату.'),
  unknownService: () => new BookingError('UNKNOWN_SERVICE', 'Такой услуги больше нет. Начните запись заново.'),
  invalidSlot: () => new BookingError('INVALID_SLOT', 'Это время недоступно. Выберите другое.'),
  notFound: () => new BookingError('NOT_FOUND', 'Запись не найдена.'),
  alreadyCancelled: () => new BookingError('ALREADY_CANCELLED', 'Эта запись уже отменена.'),
  inPast: () => new BookingError('IN_PAST', 'Эта запись уже прошла.'),
  tooLate: (minutes) =>
    new BookingError(
      'TOO_LATE',
      `Отменить или перенести запись можно не позднее чем за ${minutes} мин. до начала. Свяжитесь с администратором.`,
    ),
};

export const escapeHtml = (s = '') =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
