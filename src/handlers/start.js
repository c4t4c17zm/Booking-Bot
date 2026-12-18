import { Composer } from 'grammy';
import { mainMenu } from '../keyboards/index.js';
import { helpText, welcomeText } from '../texts.js';

export function startHandlers({ config, isAdmin }) {
  const c = new Composer();

  c.command('start', (ctx) =>
    ctx.reply(welcomeText(config, ctx.from.first_name), { parse_mode: 'HTML', reply_markup: mainMenu() }),
  );

  c.command('help', (ctx) =>
    ctx.reply(helpText(isAdmin(ctx.from.id)), { parse_mode: 'HTML', reply_markup: mainMenu() }),
  );

  return c;
}
