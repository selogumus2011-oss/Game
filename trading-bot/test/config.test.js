import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, merge, parseCapital, LIVE_CONFIRM_PHRASE } from '../src/config.js';

const load = (env, overrides) => loadConfig({ env, configPath: false, overrides });

test('defaults to paper trading', () => {
  assert.equal(load({}).mode, 'paper');
});

test('live trading needs the confirmation phrase, except in a dry run', () => {
  assert.throws(() => load({ TRADING_MODE: 'live' }), /LIVE_TRADING_CONFIRM/);
  assert.throws(() => load({ TRADING_MODE: 'live', LIVE_TRADING_CONFIRM: 'yes' }), /LIVE_TRADING_CONFIRM/);
  assert.equal(load({ TRADING_MODE: 'LIVE', LIVE_TRADING_CONFIRM: LIVE_CONFIRM_PHRASE }).mode, 'live');
  assert.equal(load({ TRADING_MODE: 'live' }, { dryRun: true }).mode, 'live');
});

test('rejects unsafe or broken settings', () => {
  assert.throws(() => load({}, { risk: { riskPerTradePct: 10 } }), /riskPerTradePct/);
  assert.throws(() => load({}, { risk: { maxPositionPct: 0 } }), /maxPositionPct/);
  assert.throws(() => load({}, { risk: { flattenMinutesBeforeClose: 40 } }), /flattenMinutesBeforeClose/);
  assert.throws(() => load({}, { watchlist: [] }), /watchlist/);
  assert.throws(() => load({}, { watchlist: [{ symbol: 'aapl' }] }), /symbol/);
  assert.throws(() => load({}, { analysis: { effort: 'extreme' } }), /effort/);
  assert.throws(() => load({ TRADING_MODE: 'yolo' }), /mode/);
});

test('overrides merge deeply; arrays replace', () => {
  const out = merge({ a: { b: 1, c: 2 }, list: [1, 2] }, { a: { c: 3 }, list: [9] });
  assert.deepEqual(out, { a: { b: 1, c: 3 }, list: [9] });
  const cfg = load({}, { risk: { stopLossPct: 2 } });
  assert.equal(cfg.risk.stopLossPct, 2);
  assert.equal(cfg.risk.takeProfitPct, 3, 'untouched siblings keep their defaults');
});

test('secrets come from the environment', () => {
  const cfg = load({ ALPACA_API_KEY_ID: 'a', ALPACA_API_SECRET_KEY: 'b', ANTHROPIC_API_KEY: 'c' });
  assert.equal(cfg.secrets.alpacaKeyId, 'a');
  assert.equal(cfg.secrets.hasAnthropicCredentials, true);
});

test('a trading budget can be given in pounds', () => {
  assert.deepEqual(parseCapital('£100'), { amount: 100, currency: 'GBP' });
  assert.deepEqual(parseCapital('100 GBP'), { amount: 100, currency: 'GBP' });
  assert.deepEqual(parseCapital('100 gbp'), { amount: 100, currency: 'GBP' });
  assert.deepEqual(parseCapital('2,500'), { amount: 2500, currency: 'USD' });
  assert.throws(() => parseCapital('a hundred quid'), /BOT_CAPITAL/);
  assert.deepEqual(load({ BOT_CAPITAL: '£100' }).risk.capital, { amount: 100, currency: 'GBP' });
  assert.equal(load({}).risk.capital, null);
  assert.throws(() => load({}, { risk: { capital: { amount: -5, currency: 'GBP' } } }), /capital.amount/);
  assert.throws(() => load({}, { risk: { capital: { amount: 5, currency: 'pounds' } } }), /currency/);
});

test('BOT_CAPITAL keeps a fixed exchange rate from the config file', async () => {
  const { writeFileSync, mkdtempSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const file = join(mkdtempSync(join(tmpdir(), 'nb-')), 'config.json');
  writeFileSync(file, JSON.stringify({ risk: { capital: { amount: 50, currency: 'GBP', fxRate: 1.3 } } }));
  const cfg = loadConfig({ env: { BOT_CAPITAL: '£100' }, configPath: file });
  assert.deepEqual(cfg.risk.capital, { amount: 100, currency: 'GBP', fxRate: 1.3 });
  const other = loadConfig({ env: { BOT_CAPITAL: '100 EUR' }, configPath: file });
  assert.equal(other.risk.capital.fxRate, undefined, 'a rate for another currency is not reused');
});
