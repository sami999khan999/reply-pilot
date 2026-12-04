/**
 * fab.js — Floating Action Button
 *
 * Drag it anywhere; on release it springs to the nearer side edge and stays
 * there across page loads. A press that barely moves is still a click.
 */

const POSITION_KEY = 'fabPosition';
const SIZE = 52; // matches the CSS width/height
const EDGE_GAP = 28; // resting distance from the side edge
const MIN_GAP = 10; // closest it may get to any edge
const DRAG_THRESHOLD = 5;

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

/**
 * @param {ShadowRoot} shadow
 * @param {{ onClick: () => void }} opts
 * @returns {{ fab: HTMLElement, setVisible: (v: boolean) => void }}
 */
export function createFAB(shadow, { onClick }) {
  const fab = document.createElement('button');
  fab.id = 'rp-fab';
  fab.setAttribute('aria-label', 'Open Reply Pilot');
  fab.setAttribute('title', 'Reply Pilot – AI reply assistant (drag to move)');

  fab.innerHTML = `
    <span class="rp-fab-pulse"></span>
    <!-- The Reply Pilot mark (icons/icon.svg): a speech bubble carrying a paper plane -->
    <svg viewBox="24 28 80 80" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path class="rp-fab-bubble" d="M42 28h44a18 18 0 0 1 18 18v28a18 18 0 0 1-18 18H58l-18 14a3 3 0 0 1-4.8-2.4V91.2A18 18 0 0 1 24 74V46a18 18 0 0 1 18-18z"/>
      <path class="rp-fab-plane" d="M41 59 87 40 62 67z"/>
      <path class="rp-fab-plane rp-fab-plane-2" d="M62 67 87 40 75 82z"/>
    </svg>
  `;

  makeDraggable(fab);
  fab.addEventListener('click', onClick);

  shadow.appendChild(fab);

  return {
    fab,
    setVisible(visible) {
      if (visible) {
        fab.classList.remove('hidden');
      } else {
        fab.classList.add('hidden');
      }
    },
  };
}

/**
 * Position lives in the `translate` property: it animates on the compositor and
 * leaves `transform` free for the hover and press effects.
 * @param {HTMLElement} fab
 */
function makeDraggable(fab) {
  // Measured from the bottom, so the button keeps its place as the window resizes.
  let rest = { side: 'right', bottom: EDGE_GAP };
  let drag = null;
  let suppressClick = false;

  const moveTo = (x, y) => {
    const cx = clamp(x, MIN_GAP, window.innerWidth - SIZE - MIN_GAP);
    const cy = clamp(y, MIN_GAP, window.innerHeight - SIZE - MIN_GAP);
    fab.style.translate = `${cx}px ${cy}px`;
    return { x: cx, y: cy };
  };

  const settle = () => moveTo(
    rest.side === 'left' ? EDGE_GAP : window.innerWidth - SIZE - EDGE_GAP,
    window.innerHeight - SIZE - rest.bottom,
  );

  settle();
  loadPosition().then(saved => {
    if (!saved || drag) return;
    rest = saved;
    settle();
  });
  window.addEventListener('resize', () => { if (!drag) settle(); });

  fab.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !e.isPrimary) return;
    suppressClick = false;
    // The computed value, so grabbing it mid-spring picks it up where it is.
    const [x = 0, y = 0] = getComputedStyle(fab).translate.split(' ').map(parseFloat);
    drag = { id: e.pointerId, dx: x - e.clientX, dy: y - e.clientY, startX: e.clientX, startY: e.clientY, at: null };
    fab.setPointerCapture(e.pointerId);
  });

  fab.addEventListener('pointermove', e => {
    if (e.pointerId !== drag?.id) return;
    if (!drag.at) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < DRAG_THRESHOLD) return;
      fab.classList.add('dragging');
    }
    drag.at = moveTo(e.clientX + drag.dx, e.clientY + drag.dy);
  });

  // Also fires after pointerup and pointercancel, so every drag ends here.
  fab.addEventListener('lostpointercapture', e => {
    if (e.pointerId !== drag?.id) return;
    const { at } = drag;
    drag = null;
    if (!at) return;
    fab.classList.remove('dragging');
    rest = {
      side: at.x + SIZE / 2 < window.innerWidth / 2 ? 'left' : 'right',
      bottom: window.innerHeight - SIZE - at.y,
    };
    settle();
    savePosition(rest);
  });

  // The browser still sends a click after a drag. Keyboard clicks have detail 0.
  fab.addEventListener('pointerup', e => {
    if (e.pointerId === drag?.id) suppressClick = !!drag.at;
  });
  fab.addEventListener('click', e => {
    if (suppressClick && e.detail) e.stopImmediatePropagation();
    suppressClick = false;
  });
}

/** @returns {Promise<{ side: 'left'|'right', bottom: number }|null>} */
async function loadPosition() {
  try {
    const { [POSITION_KEY]: saved } = await chrome.storage.local.get(POSITION_KEY);
    if (!Number.isFinite(saved?.bottom)) return null;
    return { side: saved.side === 'left' ? 'left' : 'right', bottom: saved.bottom };
  } catch {
    return null;
  }
}

async function savePosition(position) {
  try {
    await chrome.storage.local.set({ [POSITION_KEY]: position });
  } catch { /* extension reloaded under this tab: the move still holds here */ }
}
