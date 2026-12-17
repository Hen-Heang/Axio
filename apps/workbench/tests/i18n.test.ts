import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CATALOGS, DEFAULT_LOCALE, LOCALES, catalogEntries, englishEntries, format, placeholders, resolveLocale, t, translator,
} from '../lib/i18n';
import type { Catalog } from '../lib/i18n';

test('English is the default and the only complete catalog', () => {
  assert.equal(DEFAULT_LOCALE, 'en');
  assert.deepEqual([...LOCALES], ['en', 'ko', 'km']);
  assert.equal(t('views.changes.label'), 'Changes');
  assert.ok(englishEntries().length > 10);
  for (const [, text] of englishEntries()) assert.ok(text.trim(), 'an English message is empty');
});

test('every translated key exists in English and keeps its placeholders', () => {
  const english = new Map(englishEntries());
  for (const locale of LOCALES) {
    for (const [key, text] of catalogEntries(CATALOGS[locale])) {
      assert.ok(english.has(key as never), `${locale}: ${key} is not an English key`);
      assert.deepEqual(placeholders(text), placeholders(english.get(key as never)!), `${locale}: ${key} changes its placeholders`);
      assert.ok(text.trim(), `${locale}: ${key} is empty`);
    }
  }
});

test('a missing translation falls back to English', () => {
  assert.equal(translator('ko')('views.verify.label'), 'Verify');
  assert.equal(translator('km')('conversationSearch.count', { current: 2, total: 5 }), '2 of 5');
});

test('placeholders are filled, and a missing value stays visible', () => {
  assert.equal(format('{current} of {total}', { current: 1, total: 3 }), '1 of 3');
  assert.equal(format('{current} of {total}', { current: 1 }), '1 of {total}');
  assert.deepEqual(placeholders('{b} {a} {b}'), ['a', 'b']);
});

test('a language tag resolves to a supported language or English', () => {
  assert.equal(resolveLocale('ko-KR'), 'ko');
  assert.equal(resolveLocale('km_KH'), 'km');
  assert.equal(resolveLocale('EN'), 'en');
  assert.equal(resolveLocale('fr'), 'en');
  assert.equal(resolveLocale(null), 'en');
});

test('the catalog type refuses a key English does not have', () => {
  // @ts-expect-error: `views.unknown` is not an English key.
  const wrong: Catalog = { views: { unknown: 'x' } };
  assert.ok(wrong);
});
