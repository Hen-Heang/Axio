import assert from 'node:assert/strict';
import { test } from 'node:test';
import { highlightLine, highlightLines, languageFor, MAX_HIGHLIGHT_CHARS, type Token } from '../lib/highlight';

/* The in-repo highlighter: languages by path, token kinds, carried state, and text kept intact. */

const kinds = (tokens: Token[]) => tokens.filter(token => token.kind).map(token => [token.kind, token.text]);
const text = (tokens: Token[]) => tokens.map(token => token.text).join('');

test('languages come from the file name or extension', () => {
  assert.equal(languageFor('src/main/java/App.java'), 'java');
  assert.equal(languageFor('web/page.tsx'), 'typescript');
  assert.equal(languageFor('build.gradle.kts'), 'kotlin');
  assert.equal(languageFor('build.gradle'), 'groovy');
  assert.equal(languageFor('pom.xml'), 'xml');
  assert.equal(languageFor('db/V1__init.SQL'), 'sql');
  assert.equal(languageFor('README.md'), 'markdown');
  assert.equal(languageFor('config/app.yml'), 'yaml');
  assert.equal(languageFor('LICENSE'), null);
});

test('Java: keywords, types, annotations, strings, numbers and comments', () => {
  const { tokens } = highlightLine('@Override public int size() { return "a\\"b".length() + 42; } // done', 'java');
  assert.equal(text(tokens), '@Override public int size() { return "a\\"b".length() + 42; } // done');
  assert.deepEqual(kinds(tokens), [
    ['type', '@Override'], ['keyword', 'public'], ['keyword', 'int'], ['keyword', 'return'], ['string', '"a\\"b"'], ['number', '42'], ['comment', '// done'],
  ]);
  assert.deepEqual(kinds(highlightLine('List<String> names = new ArrayList<>();', 'java').tokens), [['type', 'List'], ['type', 'String'], ['keyword', 'new'], ['type', 'ArrayList']]);
});

test('a block comment and a template literal continue onto the next lines', () => {
  const lines = highlightLines(['const a = 1; /* start', 'still comment', 'end */ let b = `x', 'y` + 2;'], 'typescript');
  assert.deepEqual(kinds(lines[0]!), [['keyword', 'const'], ['number', '1'], ['comment', '/* start']]);
  assert.deepEqual(kinds(lines[1]!), [['comment', 'still comment']]);
  assert.deepEqual(kinds(lines[2]!), [['comment', 'end */'], ['keyword', 'let'], ['string', '`x']]);
  assert.deepEqual(kinds(lines[3]!), [['string', 'y`'], ['number', '2']]);
});

test('identifiers that contain keywords or digits are not split', () => {
  assert.deepEqual(kinds(highlightLine('importantValue = value2 + classic;', 'javascript').tokens), []);
});

test('JSON keys, YAML keys, SQL keywords in any case, HTML tags and attributes', () => {
  assert.deepEqual(kinds(highlightLine('  "name": "axio", "n": 3, "ok": true', 'json').tokens), [['key', '"name"'], ['string', '"axio"'], ['key', '"n"'], ['number', '3'], ['key', '"ok"'], ['literal', 'true']]);
  assert.deepEqual(kinds(highlightLine('  port: 8080 # local', 'yaml').tokens), [['key', 'port'], ['number', '8080'], ['comment', '# local']]);
  assert.deepEqual(kinds(highlightLine("select id from orders where name = 'x' -- note", 'sql').tokens), [['keyword', 'select'], ['keyword', 'from'], ['keyword', 'where'], ['string', "'x'"], ['comment', '-- note']]);
  assert.deepEqual(kinds(highlightLine('<div class="a">hi</div><!-- c -->', 'html').tokens), [['tag', 'div'], ['attr', 'class'], ['string', '"a"'], ['tag', '/div'], ['comment', '<!-- c -->']]);
  assert.deepEqual(kinds(highlightLine('a { color: #fff; } /* x */', 'css').tokens), [['comment', '/* x */']]);
});

test('Markdown headings, code fences and inline code', () => {
  const lines = highlightLines(['# Title', 'Use `npm test` here.', '```js', 'const a = 1;', '```', '- item'], 'markdown');
  assert.deepEqual(kinds(lines[0]!), [['heading', '# Title']]);
  assert.deepEqual(kinds(lines[1]!), [['string', '`npm test`']]);
  assert.deepEqual(kinds(lines[3]!), [['string', 'const a = 1;']]);
  assert.deepEqual(kinds(lines[5]!), [['keyword', '- ']]);
});

test('unknown languages and very large text stay plain, and text is never changed', () => {
  assert.deepEqual(highlightLine('anything at all', null).tokens, [{ text: 'anything at all', kind: null }]);
  const big = Array.from({ length: MAX_HIGHLIGHT_CHARS / 10 + 10 }, () => 'int a = 1;');
  assert.ok(highlightLines(big, 'java').every(tokens => tokens.every(token => token.kind === null)));
  for (const line of ['a "unterminated', '/* open', 'x = `t', "it's", '<a href=', '']) {
    for (const language of ['java', 'typescript', 'sql', 'html', 'json', 'yaml', 'markdown', 'kotlin', 'groovy', 'css', 'shell'] as const) {
      assert.equal(text(highlightLine(line, language).tokens), line, `${language}: ${line}`);
    }
  }
});
