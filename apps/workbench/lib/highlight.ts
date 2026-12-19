/*
 * A small, dependency-free syntax highlighter for the read-only code and diff views.
 *
 * It recognises only what reads well at a glance — keywords, strings, comments, numbers,
 * tags, attributes and keys — line by line, carrying just enough state to continue a
 * block comment or a multi-line string onto the next line. It is not a parser and never
 * runs anything: text in, coloured spans out. Unknown languages come back as plain text.
 */

export type Language =
  | 'java' | 'javascript' | 'typescript' | 'kotlin' | 'groovy'
  | 'html' | 'xml' | 'css' | 'json' | 'yaml' | 'sql' | 'markdown' | 'shell' | 'properties';

export type TokenKind = 'keyword' | 'string' | 'comment' | 'number' | 'type' | 'tag' | 'attr' | 'key' | 'heading' | 'literal';

export interface Token { text: string; kind: TokenKind | null }

/** What carries from one line to the next: an open block comment or multi-line string. */
export type HighlightState = { close: string; kind: 'comment' | 'string' } | null;

const EXTENSIONS: Record<string, Language> = {
  java: 'java',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  kt: 'kotlin', kts: 'kotlin',
  groovy: 'groovy', gradle: 'groovy',
  html: 'html', htm: 'html', vue: 'html', svelte: 'html',
  xml: 'xml', svg: 'xml', xsd: 'xml', xsl: 'xml',
  css: 'css', scss: 'css', less: 'css',
  json: 'json', jsonc: 'json', json5: 'json',
  yaml: 'yaml', yml: 'yaml',
  sql: 'sql',
  md: 'markdown', mdx: 'markdown', markdown: 'markdown',
  sh: 'shell', bash: 'shell', zsh: 'shell',
  properties: 'properties', env: 'properties', toml: 'properties', ini: 'properties',
};

const NAMES: Record<string, Language> = {
  'pom.xml': 'xml', dockerfile: 'shell', makefile: 'shell', gradlew: 'shell', mvnw: 'shell',
  '.gitignore': 'properties', '.editorconfig': 'properties', '.npmrc': 'properties',
};

/** The language for a path, from its file name or extension, or null when unknown. */
export function languageFor(path: string): Language | null {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  if (NAMES[name]) return NAMES[name];
  const dot = name.lastIndexOf('.');
  if (dot < 0) return null;
  return EXTENSIONS[name.slice(dot + 1)] ?? null;
}

const words = (text: string) => new Set(text.split(/\s+/).filter(Boolean));

const JS_KEYWORDS = words(`
  abstract as async await break case catch class const continue debugger declare default delete do else enum export extends
  finally for from function get if implements import in infer instanceof interface is keyof let namespace new of override
  private protected public readonly return satisfies set static super switch this throw try type typeof var void while with yield`);
const JAVA_KEYWORDS = words(`
  abstract assert break case catch class const continue default do else enum extends final finally for goto if implements
  import instanceof interface native new package private protected public record return sealed permits static strictfp
  super switch synchronized this throw throws transient try var void volatile while yield
  boolean byte char double float int long short`);
const KOTLIN_KEYWORDS = words(`
  as break class continue do else for fun if in interface is object package return super this throw try typealias typeof
  val var when while by catch constructor data enum finally get import init internal lateinit open operator out override
  private protected public sealed set suspend companion inline reified`);
const GROOVY_KEYWORDS = words(`
  as assert break case catch class def default do else enum extends final finally for if implements import in instanceof
  interface new package private protected public return static super switch this throw throws trait try var void while`);
const LITERALS = words('true false null undefined NaN Infinity');
const SQL_KEYWORDS = words(`
  add all alter and any as asc begin between by case cascade check column commit constraint create cross database default
  delete desc distinct drop else end exists foreign from full group having if in index inner insert into is join key left
  like limit not null offset on or order outer primary references returning right rollback select set sequence table then
  to transaction truncate union unique update using values view when where with
  bigint boolean char date decimal integer int numeric serial bigserial text timestamp timestamptz uuid varchar jsonb`);
const SHELL_KEYWORDS = words('if then else elif fi for while until do done case esac in function return export local readonly set unset echo exit FROM RUN CMD COPY ADD ENV ARG WORKDIR EXPOSE ENTRYPOINT USER VOLUME LABEL');

interface CLike {
  keywords: Set<string>;
  lineComments: string[];
  blocks: Array<[string, string]>;
  quotes: string[];
  /** Quotes that may continue onto the next line (template literals, triple quotes). */
  multiline: string[];
  caseInsensitive?: boolean;
  /** Capitalised identifiers read as types (Java, Kotlin, TypeScript). */
  types?: boolean;
  /** `#` starts a line comment only at a word boundary (shell). */
  annotations?: boolean;
}

const C_LIKE: Partial<Record<Language, CLike>> = {
  java: { keywords: JAVA_KEYWORDS, lineComments: ['//'], blocks: [['/*', '*/']], quotes: ['"""', '"', "'"], multiline: ['"""'], types: true, annotations: true },
  javascript: { keywords: JS_KEYWORDS, lineComments: ['//'], blocks: [['/*', '*/']], quotes: ['`', '"', "'"], multiline: ['`'], types: true },
  typescript: { keywords: JS_KEYWORDS, lineComments: ['//'], blocks: [['/*', '*/']], quotes: ['`', '"', "'"], multiline: ['`'], types: true },
  kotlin: { keywords: KOTLIN_KEYWORDS, lineComments: ['//'], blocks: [['/*', '*/']], quotes: ['"""', '"', "'"], multiline: ['"""'], types: true, annotations: true },
  groovy: { keywords: GROOVY_KEYWORDS, lineComments: ['//'], blocks: [['/*', '*/']], quotes: ["'''", '"""', '"', "'"], multiline: ["'''", '"""'], types: true, annotations: true },
  css: { keywords: words('@media @import @layer @supports @keyframes @font-face @tailwind @apply @theme @custom-variant !important'), lineComments: [], blocks: [['/*', '*/']], quotes: ['"', "'"], multiline: [] },
  sql: { keywords: SQL_KEYWORDS, lineComments: ['--'], blocks: [['/*', '*/']], quotes: ["'", '"'], multiline: [], caseInsensitive: true },
  shell: { keywords: SHELL_KEYWORDS, lineComments: ['#'], blocks: [], quotes: ['"', "'"], multiline: [] },
  properties: { keywords: new Set(), lineComments: ['#', ';'], blocks: [], quotes: ['"', "'"], multiline: [] },
};

class Builder {
  readonly tokens: Token[] = [];
  push(text: string, kind: TokenKind | null) {
    if (text === '') return;
    const last = this.tokens.at(-1);
    if (last && last.kind === kind) last.text += text;
    else this.tokens.push({ text, kind });
  }
}

const IDENT = /[A-Za-z_$@][\w$-]*/y;
const NUMBER = /(?:0[xX][\da-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)[a-zA-Z%]*/y;

function at(text: string, index: number, pattern: RegExp): string | null {
  pattern.lastIndex = index;
  const match = pattern.exec(text);
  return match ? match[0] : null;
}

/** Ends a string started by `quote` on this line, honouring backslash escapes. -1 if it does not end. */
function stringEnd(line: string, from: number, quote: string): number {
  for (let index = from; index < line.length; index += 1) {
    if (line[index] === '\\' && quote !== "'''" ) { index += 1; continue; }
    if (line.startsWith(quote, index)) return index + quote.length;
  }
  return -1;
}

function continueState(line: string, state: NonNullable<HighlightState>, out: Builder): { index: number; state: HighlightState } {
  const end = state.kind === 'string' ? stringEnd(line, 0, state.close) : (() => {
    const found = line.indexOf(state.close);
    return found < 0 ? -1 : found + state.close.length;
  })();
  if (end < 0) {
    out.push(line, state.kind);
    return { index: line.length, state };
  }
  out.push(line.slice(0, end), state.kind);
  return { index: end, state: null };
}

function cLike(line: string, config: CLike, state: HighlightState, language: Language): { tokens: Token[]; state: HighlightState } {
  const out = new Builder();
  let index = 0;
  if (state) ({ index, state } = continueState(line, state, out));
  let plainStart = index;
  const flush = (to: number) => { out.push(line.slice(plainStart, to), null); };
  while (index < line.length) {
    const char = line[index] as string;
    const lineComment = config.lineComments.find(marker => line.startsWith(marker, index)
      && (marker !== '#' || language !== 'shell' || index === 0 || /\s/.test(line[index - 1] ?? ' ')));
    if (lineComment) {
      flush(index);
      out.push(line.slice(index), 'comment');
      return { tokens: out.tokens, state: null };
    }
    const block = config.blocks.find(([open]) => line.startsWith(open, index));
    if (block) {
      flush(index);
      const end = line.indexOf(block[1], index + block[0].length);
      if (end < 0) {
        out.push(line.slice(index), 'comment');
        return { tokens: out.tokens, state: { close: block[1], kind: 'comment' } };
      }
      out.push(line.slice(index, end + block[1].length), 'comment');
      index = end + block[1].length;
      plainStart = index;
      continue;
    }
    const quote = config.quotes.find(candidate => line.startsWith(candidate, index));
    if (quote) {
      flush(index);
      const end = stringEnd(line, index + quote.length, quote);
      if (end < 0) {
        out.push(line.slice(index), 'string');
        return { tokens: out.tokens, state: config.multiline.includes(quote) ? { close: quote, kind: 'string' } : null };
      }
      out.push(line.slice(index, end), 'string');
      index = end;
      plainStart = index;
      continue;
    }
    const previous = index === 0 ? '' : line[index - 1] as string;
    if (/\d/.test(char) && !/[\w$]/.test(previous)) {
      const number = at(line, index, NUMBER);
      if (number) {
        flush(index);
        out.push(number, 'number');
        index += number.length;
        plainStart = index;
        continue;
      }
    }
    if (/[A-Za-z_$@]/.test(char) && !/[\w$]/.test(previous)) {
      const word = at(line, index, IDENT) ?? char;
      const bare = language === 'css' ? word : word.replace(/-.*$/, '');
      const lookup = config.caseInsensitive ? bare.toLowerCase() : bare;
      let kind: TokenKind | null = null;
      if (config.keywords.has(lookup)) kind = 'keyword';
      else if (LITERALS.has(bare)) kind = 'literal';
      else if (bare.startsWith('@') && config.annotations) kind = 'type';
      else if (config.types && /^[A-Z][a-z0-9]\w*$/.test(bare)) kind = 'type';
      if (kind) {
        flush(index);
        out.push(bare, kind);
        index += bare.length;
        plainStart = index;
        continue;
      }
      index += Math.max(1, bare.length);
      continue;
    }
    index += 1;
  }
  flush(index);
  // A line wholly inside a block comment or string leaves it open for the next one.
  return { tokens: out.tokens, state };
}

function markup(line: string, state: HighlightState): { tokens: Token[]; state: HighlightState } {
  const out = new Builder();
  let index = 0;
  if (state) ({ index, state } = continueState(line, state, out));
  while (index < line.length) {
    if (line.startsWith('<!--', index)) {
      const end = line.indexOf('-->', index + 4);
      if (end < 0) {
        out.push(line.slice(index), 'comment');
        return { tokens: out.tokens, state: { close: '-->', kind: 'comment' } };
      }
      out.push(line.slice(index, end + 3), 'comment');
      index = end + 3;
      continue;
    }
    const tag = /<\/?[A-Za-z][\w:.-]*/y;
    tag.lastIndex = index;
    const opened = tag.exec(line);
    if (opened) {
      out.push('<', null);
      out.push(opened[0].slice(1), 'tag');
      index += opened[0].length;
      // Attributes up to the end of the tag on this line.
      while (index < line.length && line[index] !== '>') {
        const attr = /[A-Za-z_:@][\w:.-]*/y;
        attr.lastIndex = index;
        const name = attr.exec(line);
        if (name) { out.push(name[0], 'attr'); index += name[0].length; continue; }
        const quote = line[index];
        if (quote === '"' || quote === "'") {
          const end = line.indexOf(quote, index + 1);
          const stop = end < 0 ? line.length : end + 1;
          out.push(line.slice(index, stop), 'string');
          index = stop;
          continue;
        }
        out.push(line[index] as string, null);
        index += 1;
      }
      continue;
    }
    out.push(line[index] as string, null);
    index += 1;
  }
  return { tokens: out.tokens, state };
}

function json(line: string): Token[] {
  const out = new Builder();
  let index = 0;
  while (index < line.length) {
    const char = line[index] as string;
    if (char === '"') {
      const end = stringEnd(line, index + 1, '"');
      const stop = end < 0 ? line.length : end;
      const isKey = /^\s*:/.test(line.slice(stop));
      out.push(line.slice(index, stop), isKey ? 'key' : 'string');
      index = stop;
      continue;
    }
    if (line.startsWith('//', index)) { out.push(line.slice(index), 'comment'); break; }
    if (/[-\d]/.test(char)) {
      const number = at(line, index, /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y);
      if (number) { out.push(number, 'number'); index += number.length; continue; }
    }
    const literal = at(line, index, /true|false|null/y);
    if (literal) { out.push(literal, 'literal'); index += literal.length; continue; }
    out.push(char, null);
    index += 1;
  }
  return out.tokens;
}

function yamlValue(value: string, out: Builder) {
  const found = value.search(/(^|\s)#/);
  const comment = found < 0 ? -1 : value.indexOf('#', found);
  const body = comment < 0 ? value : value.slice(0, comment);
  const rest = comment < 0 ? '' : value.slice(comment);
  const trimmed = body.trim();
  const lead = body.slice(0, body.length - body.trimStart().length);
  const tail = body.slice(lead.length + trimmed.length);
  out.push(lead, null);
  if (/^(['"]).*\1$/.test(trimmed)) out.push(trimmed, 'string');
  else if (/^-?\d+(\.\d+)?$/.test(trimmed)) out.push(trimmed, 'number');
  else if (/^(true|false|null|yes|no|on|off|~)$/i.test(trimmed)) out.push(trimmed, 'literal');
  else out.push(trimmed, null);
  out.push(tail, null);
  out.push(rest, 'comment');
}

function yaml(line: string): Token[] {
  const out = new Builder();
  if (/^\s*#/.test(line)) { out.push(line, 'comment'); return out.tokens; }
  if (/^(---|\.\.\.)\s*$/.test(line)) { out.push(line, 'keyword'); return out.tokens; }
  const match = /^(\s*(?:-\s+)?)((?:"[^"]*"|'[^']*'|[^\s:#][^:#]*?))(\s*:)(?=\s|$)(.*)$/.exec(line);
  if (match) {
    out.push(match[1] ?? '', null);
    out.push(match[2] ?? '', 'key');
    out.push(match[3] ?? '', null);
    yamlValue(match[4] ?? '', out);
    return out.tokens;
  }
  const item = /^(\s*-\s+)(.*)$/.exec(line);
  if (item) {
    out.push(item[1] ?? '', null);
    yamlValue(item[2] ?? '', out);
    return out.tokens;
  }
  yamlValue(line, out);
  return out.tokens;
}

function markdown(line: string, state: HighlightState): { tokens: Token[]; state: HighlightState } {
  const out = new Builder();
  if (/^\s*(```|~~~)/.test(line)) {
    out.push(line, 'string');
    return { tokens: out.tokens, state: state ? null : { close: '```', kind: 'string' } };
  }
  if (state) { out.push(line, 'string'); return { tokens: out.tokens, state }; }
  if (/^\s{0,3}#{1,6}\s/.test(line)) { out.push(line, 'heading'); return { tokens: out.tokens, state: null }; }
  const list = /^(\s*(?:[-*+]|\d+[.)])\s+|\s*>\s?)/.exec(line);
  let index = 0;
  if (list) { out.push(list[0], 'keyword'); index = list[0].length; }
  while (index < line.length) {
    if (line[index] === '`') {
      const end = line.indexOf('`', index + 1);
      if (end > index) { out.push(line.slice(index, end + 1), 'string'); index = end + 1; continue; }
    }
    if (line.startsWith('<!--', index)) { out.push(line.slice(index), 'comment'); break; }
    out.push(line[index] as string, null);
    index += 1;
  }
  return { tokens: out.tokens, state: null };
}

/** Tokens for one line, given the state the previous line ended in. */
export function highlightLine(line: string, language: Language | null, state: HighlightState = null): { tokens: Token[]; state: HighlightState } {
  if (language === null || line === '') return { tokens: line === '' ? [] : [{ text: line, kind: null }], state };
  switch (language) {
    case 'html': case 'xml': return markup(line, state);
    case 'json': return { tokens: json(line), state: null };
    case 'yaml': return { tokens: yaml(line), state: null };
    case 'markdown': return markdown(line, state);
    default: {
      const config = C_LIKE[language];
      return config ? cLike(line, config, state, language) : { tokens: [{ text: line, kind: null }], state: null };
    }
  }
}

/** Above this much text the view stays plain, so a very large file still opens quickly. */
export const MAX_HIGHLIGHT_CHARS = 300_000;

/** Tokens for consecutive lines of one file, carrying state from each line to the next. */
export function highlightLines(lines: readonly string[], language: Language | null): Token[][] {
  let state: HighlightState = null;
  let total = 0;
  for (const line of lines) total += line.length + 1;
  if (language === null || total > MAX_HIGHLIGHT_CHARS) return lines.map(line => (line === '' ? [] : [{ text: line, kind: null }]));
  return lines.map(line => {
    const result = highlightLine(line, language, state);
    state = result.state;
    return result.tokens;
  });
}
