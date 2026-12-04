import test from 'node:test';
import assert from 'node:assert/strict';
import { formatPrice, describePrice } from '../src/shared/models.js';
import { scrollCSS } from '../src/shared/scroll.js';

test('prices read as compact dollars per million tokens', () => {
  assert.equal(formatPrice(0.8), '$0.80');
  assert.equal(formatPrice(3.1), '$3.10');
  assert.equal(formatPrice(15), '$15');
  assert.equal(formatPrice(0.004), '<$0.01');
  assert.equal(formatPrice(0), '$0');
  assert.equal(formatPrice(null), null);
  assert.equal(formatPrice(-1), null);
});

test('free models get a tag, priced ones a price, unknown ones nothing', () => {
  assert.deepEqual(describePrice({ id: 'a/b', name: 'x', free: true, prompt: 0, completion: 0 }), { kind: 'free' });
  assert.deepEqual(describePrice({ id: 'a/b', name: 'x', prompt: 0.8, completion: 3.1 }), { kind: 'price', text: '$0.80 / $3.10' });
  assert.deepEqual(describePrice({ id: 'openrouter/auto', name: 'Auto', prompt: null, completion: null }), { kind: 'none' });
  assert.deepEqual(describePrice(undefined), { kind: 'none' });
});

test('the shadow-root scroll CSS declares its tokens on :host', () => {
  const css = scrollCSS({ shadow: true });
  assert.match(css, /^:host\{--gs-thumb-size:5px;/);
  assert.match(css, /--gs-thumb-bg:color-mix\(in srgb, var\(--rp-text\) 24%, transparent\)/);
  assert.ok(!/html\{scrollbar-width:none\}/.test(css), 'never hides the host page\'s scrollbar');
});
