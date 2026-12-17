import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { CONTEXT_KEY, detailsOpen, PRE_PAINT } from '../components/shell/pre-paint';

/** Runs the pre-paint script against a stand-in document, as the browser would before first paint. */
function prePaint(saved: Record<string, string>, cookie: string): Record<string, string> {
  const dataset: Record<string, string> = {};
  const documentElement = { dataset, classList: { add: () => undefined }, style: { setProperty: () => undefined } };
  vm.runInNewContext(PRE_PAINT, {
    document: { documentElement, cookie },
    localStorage: { getItem: (key: string) => saved[key] ?? null },
    matchMedia: () => ({ matches: false }),
  });
  return dataset;
}

test('the details drawer: a saved choice wins; with none, Work opens it and Personal does not', () => {
  assert.equal(detailsOpen(null, 'personal'), false);
  assert.equal(detailsOpen(null, 'work'), true);
  assert.equal(detailsOpen('open', 'personal'), true, 'a person who opened it keeps it open');
  assert.equal(detailsOpen('closed', 'work'), false);
});

test('the pre-paint script agrees with detailsOpen, so the drawer never flashes', () => {
  assert.equal(prePaint({}, '').context, 'closed', 'Personal is the default mode');
  assert.equal(prePaint({}, 'axio_mode=personal').context, 'closed');
  assert.equal(prePaint({}, 'axio_mode=work').context, undefined);
  assert.equal(prePaint({}, 'other=1; axio_mode=work').context, undefined);
  assert.equal(prePaint({ [CONTEXT_KEY]: 'open' }, 'axio_mode=personal').context, undefined);
  assert.equal(prePaint({ [CONTEXT_KEY]: 'closed' }, 'axio_mode=work').context, 'closed');
  assert.equal(prePaint({}, 'axio_mode=workish').context, 'closed', 'only the exact value counts');
});
