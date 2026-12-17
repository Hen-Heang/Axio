import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestProjectName, typedPath } from '../lib/add-project';

test('a pasted path loses surrounding quotes and spaces', () => {
  assert.equal(typedPath('  "E:\\Projects\\olv-root"  '), 'E:\\Projects\\olv-root');
  assert.equal(typedPath("'/home/me/api'"), '/home/me/api');
  assert.equal(typedPath('E:\\a "b"'), 'E:\\a "b"');
  assert.equal(typedPath('   '), '');
});

test('the suggested name is the folder name, on either platform', () => {
  assert.equal(suggestProjectName('E:\\Projects\\olv-root'), 'olv-root');
  assert.equal(suggestProjectName('E:\\Projects\\olv-root\\'), 'olv-root');
  assert.equal(suggestProjectName('/home/me/saas-ucm/'), 'saas-ucm');
  assert.equal(suggestProjectName('"C:\\work\\my service"'), 'my service');
  assert.equal(suggestProjectName('C:\\'), '');
  assert.equal(suggestProjectName(''), '');
});

test('the example folder follows the computer: no drive letter on a Mac', async () => {
  const { browserPlatform, exampleFolder } = await import('../lib/add-project');
  assert.equal(exampleFolder(browserPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36')), '~/Documents/Projects/my-project');
  assert.equal(exampleFolder(browserPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')), 'D:\\Projects\\my-project');
  assert.equal(exampleFolder(browserPlatform('Mozilla/5.0 (X11; Linux x86_64)')), '~/projects/my-project');
});
