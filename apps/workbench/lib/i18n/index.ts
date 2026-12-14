import { en } from './messages/en';
import { km } from './messages/km';
import { ko } from './messages/ko';
import type { Catalog, MessageKey } from './types';

/*
 * Interface text for the workbench. Pure and dependency-free, so server components,
 * client components and unit tests share it. English is the source; Korean and Khmer
 * are prepared but empty, and any missing message falls back to English.
 *
 * Only English is active: there is no language preference yet, so `t` is English. When
 * one is added it should be stored as a cookie (the server renders most pages), set
 * `<html lang>`, and add each script's font to the stack in app/layout.tsx.
 */

export type { Catalog, MessageKey, Messages } from './types';

export const LOCALES = ['en', 'ko', 'km'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

/** BCP 47 tag and English name of each language. */
export const LOCALE_INFO: Record<Locale, { tag: string; name: string }> = {
  en: { tag: 'en', name: 'English' },
  ko: { tag: 'ko', name: 'Korean' },
  km: { tag: 'km', name: 'Khmer' },
};

export const CATALOGS: Record<Locale, Catalog> = { en, ko, km };

export function resolveLocale(value: string | null | undefined): Locale {
  const base = (value ?? '').trim().toLowerCase().split(/[-_]/)[0];
  return (LOCALES as readonly string[]).includes(base ?? '') ? base as Locale : DEFAULT_LOCALE;
}

function lookup(catalog: Catalog, key: string): string | undefined {
  let node: unknown = catalog;
  for (const part of key.split('.')) {
    if (!node || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
}

export type Values = Record<string, string | number>;

/** Fills `{name}` placeholders. A placeholder with no value stays visible, so a gap is noticed. */
export function format(message: string, values: Values = {}): string {
  return message.replace(/\{(\w+)\}/g, (match, name: string) => (name in values ? String(values[name]) : match));
}

/** The placeholders a message uses, sorted; tests compare them across languages. */
export function placeholders(message: string): string[] {
  return [...new Set([...message.matchAll(/\{(\w+)\}/g)].map(match => match[1]!))].sort();
}

export function translator(locale: Locale): (key: MessageKey, values?: Values) => string {
  const catalog = CATALOGS[locale];
  return (key, values) => format(lookup(catalog, key) ?? lookup(en, key) ?? key, values);
}

/** The active language's text. English until a language preference exists. */
export const t = translator(DEFAULT_LOCALE);

/** Every key with its English text, for the catalog tests. */
export function englishEntries(): [MessageKey, string][] {
  const entries: [MessageKey, string][] = [];
  const walk = (node: object, prefix: string) => {
    for (const [name, value] of Object.entries(node)) {
      if (typeof value === 'string') entries.push([`${prefix}${name}` as MessageKey, value]);
      else walk(value as object, `${prefix}${name}.`);
    }
  };
  walk(en, '');
  return entries;
}

export function catalogEntries(catalog: Catalog): [string, string][] {
  const entries: [string, string][] = [];
  const walk = (node: object, prefix: string) => {
    for (const [name, value] of Object.entries(node)) {
      if (typeof value === 'string') entries.push([`${prefix}${name}`, value]);
      else if (value && typeof value === 'object') walk(value, `${prefix}${name}.`);
    }
  };
  walk(catalog, '');
  return entries;
}
