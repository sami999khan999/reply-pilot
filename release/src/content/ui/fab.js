/**
 * fab.js — Floating Action Button
 *
 * @param {ShadowRoot} shadow
 * @param {{ onClick: () => void }} opts
 * @returns {{ fab: HTMLElement, setVisible: (v: boolean) => void }}
 */
export function createFAB(shadow, { onClick }) {
  const fab = document.createElement('button');
  fab.id = 'rp-fab';
  fab.setAttribute('aria-label', 'Open Reply Pilot');
  fab.setAttribute('title', 'Reply Pilot – AI reply assistant');

  fab.innerHTML = `
    <span class="rp-fab-pulse"></span>
    <!-- The Reply Pilot mark (icons/icon.svg): a speech bubble carrying a paper plane -->
    <svg viewBox="24 28 80 80" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path class="rp-fab-bubble" d="M42 28h44a18 18 0 0 1 18 18v28a18 18 0 0 1-18 18H58l-18 14a3 3 0 0 1-4.8-2.4V91.2A18 18 0 0 1 24 74V46a18 18 0 0 1 18-18z"/>
      <path class="rp-fab-plane" d="M41 59 87 40 62 67z"/>
      <path class="rp-fab-plane rp-fab-plane-2" d="M62 67 87 40 75 82z"/>
    </svg>
  `;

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
