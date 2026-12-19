import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clampSize, fitScale, PREVIEW_SANDBOX, previewHost, previewPath, previewUrl, VIEWPORTS } from '../lib/preview';

const live = { url: 'http://localhost:3000', port: 3000, portConfirmed: true, service: true, state: 'running' };

test('the preview frames only a confirmed local service, on the loopback name Axio is not using', () => {
  assert.equal(previewUrl(live, '127.0.0.1:4327'), 'http://localhost:3000/');
  assert.equal(previewUrl(live, 'localhost:4327', '/sign-in?next=%2F#form'), 'http://127.0.0.1:3000/sign-in?next=%2F#form');
  assert.equal(previewHost('127.0.0.1'), 'localhost');
  for (const source of [
    { ...live, portConfirmed: false },
    { ...live, url: null },
    { ...live, service: false },
    { ...live, state: 'stopped' },
    { ...live, state: 'failed' },
    { ...live, port: 80 },
    { ...live, port: 70000 },
  ]) assert.equal(previewUrl(source, '127.0.0.1:4327'), null, JSON.stringify(source));
});

test('a typed address stays on the same origin', () => {
  assert.equal(previewPath(''), '/');
  assert.equal(previewPath('/dashboard?tab=1'), '/dashboard?tab=1');
  for (const unsafe of ['https://evil.example', '//evil.example/x', 'javascript:alert(1)', '/a b', '/a\\b', 'relative', `/${'a'.repeat(600)}`, '/\u0000x', 'data:text/html,x']) {
    assert.equal(previewPath(unsafe), null, unsafe);
    assert.equal(previewUrl(live, '127.0.0.1', unsafe), null, unsafe);
  }
});

test('viewports, custom sizes and fitting', () => {
  assert.deepEqual(VIEWPORTS.find(viewport => viewport.id === 'phone'), { id: 'phone', label: 'iPhone 15 Pro Max', width: 430, height: 932 });
  assert.deepEqual(clampSize(10, 99999), { width: 320, height: 2400 });
  assert.deepEqual(clampSize(Number.NaN, 900.4), { width: 320, height: 900 });
  assert.equal(fitScale({ width: 1440, height: 900 }, { width: 720, height: 900 }), 0.5);
  assert.equal(fitScale({ width: 430, height: 932 }, { width: 1200, height: 1000 }), 1, 'never enlarged');
  assert.equal(PREVIEW_SANDBOX.includes('allow-top-navigation'), false);
});

test('the viewport presets, zoom and the reason the preview is empty', async () => {
  const { VIEWPORTS, zoomScale, previewStatus } = await import('../lib/preview');
  assert.deepEqual(VIEWPORTS.map(viewport => `${viewport.width}x${viewport.height}`), ['1440x900', '1366x768', '768x1024', '375x812', '430x932']);
  assert.equal(zoomScale('50', { width: 1440, height: 900 }, { width: 2000, height: 2000 }), 0.5);
  assert.equal(zoomScale('fit', { width: 1440, height: 900 }, { width: 720, height: 2000 }), 0.5);
  const base = { url: 'http://localhost:3000', port: 3000, portConfirmed: true, service: true, state: 'running' };
  assert.equal(previewStatus(base), null);
  assert.equal(previewStatus({ ...base, state: 'starting', portConfirmed: false })?.title, 'Starting');
  assert.equal(previewStatus({ ...base, state: 'stopped' })?.title, 'Stopped');
  assert.equal(previewStatus({ ...base, state: 'failed', message: 'Port 3000 is already in use' })?.detail, 'Port 3000 is already in use');
  assert.equal(previewStatus({ ...base, service: false })?.title, 'Not a service');
});
