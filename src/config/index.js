import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { IANAZone } from 'luxon';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const SERVICE_ID_RE = /^[a-z0-9_-]{1,16}$/i;

export function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function fail(msg) {
  throw new Error(`config.json: ${msg}`);
}

function checkInterval(obj, where) {
  if (!obj || !TIME_RE.test(obj.start) || !TIME_RE.test(obj.end)) {
    fail(`${where}: ожидается { "start": "HH:MM", "end": "HH:MM" }`);
  }
  if (toMinutes(obj.start) >= toMinutes(obj.end)) fail(`${where}: start должен быть раньше end`);
}

function positiveInt(value, name) {
  if (!Number.isInteger(value) || value <= 0) fail(`${name} должен быть положительным целым числом`);
}

/** Проверяет структуру конфига и возвращает его с нормализованными полями. */
export function validateConfig(raw) {
  const cfg = structuredClone(raw);

  if (!cfg.timezone || !IANAZone.isValidZone(cfg.timezone)) {
    fail(`timezone "${cfg.timezone}" не является корректной IANA-зоной (например, Europe/Moscow)`);
  }
  positiveInt(cfg.slotStepMinutes, 'slotStepMinutes');
  positiveInt(cfg.bookingDaysAhead, 'bookingDaysAhead');
  cfg.minLeadTimeMinutes ??= 0;
  cfg.cancelDeadlineMinutes ??= 0;
  cfg.reminders ??= { hoursBefore: [24, 2] };
  cfg.reminders.hoursBefore = [...new Set(cfg.reminders.hoursBefore)].sort((a, b) => b - a);
  cfg.breaks ??= [];

  if (!cfg.workingHours) fail('не задан workingHours');
  for (const day of WEEKDAYS) {
    const hours = cfg.workingHours[day];
    if (hours === null || hours === undefined) {
      cfg.workingHours[day] = null;
      continue;
    }
    checkInterval(hours, `workingHours.${day}`);
  }
  cfg.breaks.forEach((b, i) => checkInterval(b, `breaks[${i}]`));

  if (!Array.isArray(cfg.services) || cfg.services.length === 0) fail('services должен быть непустым массивом');
  const ids = new Set();
  for (const [i, s] of cfg.services.entries()) {
    if (!SERVICE_ID_RE.test(s.id ?? '')) fail(`services[${i}].id: латиница/цифры, до 16 символов`);
    if (ids.has(s.id)) fail(`services: повторяющийся id "${s.id}"`);
    ids.add(s.id);
    if (!s.name) fail(`services[${i}].name не задан`);
    positiveInt(s.durationMinutes, `services[${i}].durationMinutes`);
  }

  return cfg;
}

export function loadConfig(file = process.env.CONFIG_PATH || path.join(ROOT, 'config.json')) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`Не удалось прочитать ${file}: ${err.message}`);
  }
  return validateConfig(raw);
}

export function findService(config, id) {
  return config.services.find((s) => s.id === id) ?? null;
}
