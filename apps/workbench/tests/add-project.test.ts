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
