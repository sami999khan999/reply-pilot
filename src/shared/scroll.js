/**
 * scroll.js — glass-scroll everywhere something scrolls.
 *
 * Give any scrolling element the class `scroll` and call enhanceScrolls() on
 * its root: the element is wrapped in a positioned `.gs-area`, its native bar
 * is hidden, and glass-scroll draws an overlay thumb on top. Every other
 * scrollbar in the same tree (a textarea, say) gets the matching native theme.
 *
 * The thumb takes its colour from the --rp-text token, so it follows the
 * panel's per-site palette and the popup's theme without its own dark mode.
 */

import { buildCSS, createGlassScroll } from './vendor/glass-scroll/core.js';

const THEME = {
  thumbSize: 5,
  thumbSizeHover: 7,
  thumbBlur: 4,
  edgeOffset: 3,
  thumbBg: 'color-mix(in srgb, var(--rp-text) 24%, transparent)',
  thumbBgHover: 'color-mix(in srgb, var(--rp-text) 40%, transparent)',
  thumbBgActive: 'color-mix(in srgb, var(--rp-text) 55%, transparent)',
  thumbShadow: 'none',
  trackBg: 'transparent',
};

/**
 * The stylesheet. In a shadow root `:root` matches nothing, so the tokens are
 * also declared on `:host`, from where they inherit into the whole tree.
 *
 * @param {{ shadow?: boolean }} [opts]
 * @returns {string}
 */
export function scrollCSS({ shadow = false } = {}) {
  const css = buildCSS({
    scope: 'all',
    colorScheme: 'light', // colours come from --rp-text, which already tracks the scheme
    theme: { ...THEME, dark: {} },
    hideDocument: false,
    hideNative: '',
  });
  if (!shadow) return css;

  // buildCSS opens with `:root{<tokens>;<mapping>}` — repeat that block on :host.
  const rootBlock = css.slice(0, css.indexOf('}') + 1);
  return `${rootBlock.replace(/^:root/, ':host')}\n${css}`;
}

/** Live instances, so enhancing twice is harmless. */
const instances = new WeakMap();

/**
 * Turns every `.scroll` element under root into a glass-scroll area.
 * An element may name a class for its wrapper with data-scroll-area, so the
 * wrapper can take over the element's place in a flex layout.
 *
 * @param {ParentNode} root
 * @returns {Map<HTMLElement, { update: () => void, destroy: () => void }>}
 */
export function enhanceScrolls(root) {
  const out = new Map();
  const elements = root.querySelectorAll('.scroll');
  for (const el of elements) out.set(el, enhanceScroll(el));
  return out;
}

/**
 * @param {HTMLElement} el
 * @returns {{ update: () => void, reveal: () => void, destroy: () => void }}
 */
export function enhanceScroll(el) {
  const existing = instances.get(el);
  if (existing) return existing;

  let area = el.parentElement;
  if (!area?.classList.contains('gs-area')) {
    area = el.ownerDocument.createElement('div');
    area.className = ['gs-area', el.dataset.scrollArea || ''].join(' ').trim();
    el.replaceWith(area);
    area.appendChild(el);
  }
  area.dataset.axis = 'y';
  el.classList.add('gs-scroller');

  // Inside the panel's shadow root, glass-scroll's document-wide pointermove
  // listener lives on the chat page itself. Its edge-reveal check reads layout
  // (getBoundingClientRect) on every mouse move, which on a busy chat app can
  // force a synchronous layout per move. Off there: the thumb still shows on
  // scroll and on hover.
  const inShadow = el.getRootNode() instanceof ShadowRoot;
  const instance = createGlassScroll(el, {
    axis: 'y',
    container: area,
    hideDelay: 900,
    minThumbSize: 32,
    edgeReveal: inShadow ? 0 : 44,
  });
  instances.set(el, instance);
  return instance;
}

/**
 * Glass-scroll for a whole page (the popup), where the document scrolls.
 * @returns {{ update: () => void, destroy: () => void }}
 */
export function enhancePageScroll() {
  const style = document.createElement('style');
  style.textContent = `${scrollCSS()}\nhtml{scrollbar-width:none}html::-webkit-scrollbar{display:none}`;
  document.head.appendChild(style);
  return createGlassScroll(window, { axis: 'y', hideDelay: 900, minThumbSize: 32 });
}
