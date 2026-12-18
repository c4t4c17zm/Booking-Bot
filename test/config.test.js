import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, validateConfig } from '../src/config/index.js';
import { config } from './helpers/fixtures.js';

const clone = () => structuredClone(config);

test('config.json из репозитория валиден', () => {
  const cfg = loadConfig();
  assert.ok(cfg.services.length > 0);
});

test('напоминания сортируются по убыванию', () => {
  assert.deepEqual(config.reminders.hoursBefore, [24, 2]);
});

test('ошибки конфигурации понятны', () => {
  const bad = (mutate, re) => {
    const c = clone();
    mutate(c);
    assert.throws(() => validateConfig(c), re);
  };
  bad((c) => (c.timezone = 'Mars/Base'), /timezone/);
  bad((c) => (c.workingHours.mon = { start: '18:00', end: '10:00' }), /раньше/);
  bad((c) => (c.services[1].id = c.services[0].id), /повторяющийся/);
  bad((c) => (c.services[0].durationMinutes = 0), /durationMinutes/);
  bad((c) => (c.services[0].id = 'очень длинный id'), /id/);
});
