import type { en } from './messages/en';

type Widen<T> = { readonly [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };
type DeepPartial<T> = { readonly [K in keyof T]?: T[K] extends string ? string : DeepPartial<T[K]> };

/** The shape of the English catalog, with its text widened to any string. */
export type Messages = Widen<typeof en>;
/** Another language: any subset of the English keys, and no key English lacks. */
export type Catalog = DeepPartial<typeof en>;

type Paths<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Paths<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

/** Every message key, such as `views.agent.label`. */
export type MessageKey = Paths<typeof en>;
