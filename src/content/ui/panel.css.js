/**
 * panel.css.js — the panel's design system.
 *
 * Identity: the same boarding pass as the toolbar popup. An accent ticket heads
 * the panel (its tear-off stub is the close button); below it, plain cards with
 * a title, a one-line hint and a monospace value chip. Zero external assets,
 * since the page's CSP blocks remote fonts and images inside the shadow root.
 *
 * The palette is NOT fixed. Every colour below resolves from a small set of
 * tokens that `ui/theme.js` writes onto the shadow host after reading the colours
 * the chat app is actually using, so the panel matches WhatsApp light, Discord
 * dark, Slack aubergine and everything else without per-platform rules. Derived
 * shades are `color-mix()` against those tokens rather than literals — that is
 * what lets one stylesheet serve both light and dark.
 *
 * The values declared here are only the fallback for the moment before
 * detection runs, or if the host page yields nothing readable.
 */

/** @returns {string} CSS adopted into the Shadow DOM */
export const PANEL_CSS = /* css */`
  *, *::before, *::after {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }

  :host {
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;

    /* Overwritten per-site by ui/theme.js — see the note above. */
    --rp-scheme: dark;
    --rp-bg: #0a0f1e;
    --rp-bg-2: #0d1528;
    --rp-surface: #111a30;
    --rp-surface-2: #17233e;
    --rp-text: #e9eefb;
    --rp-muted: #93a4c4;
    --rp-dim: #5c6d92;
    --rp-accent: #ffb454;
    --rp-accent-2: #ff8a3d;
    --rp-on-accent: var(--rp-on-accent);
    --rp-elevate: #ffffff;
    --rp-shadow-color: #000000;
    --rp-shadow-strength: 55%;
    --rp-success: #4ade80;
    --rp-warn: #fbbf24;
    --rp-error: #f87171;

    /* Derived once, so the rules below stay readable. */
    --rp-border: color-mix(in srgb, var(--rp-elevate) 16%, transparent);
    --rp-border-strong: color-mix(in srgb, var(--rp-elevate) 30%, transparent);
    --rp-grid: color-mix(in srgb, var(--rp-text) 5%, transparent);
    --rp-radar: var(--rp-accent);
    --rp-accent-glow: color-mix(in srgb, var(--rp-accent) 35%, transparent);
    --rp-hover: color-mix(in srgb, var(--rp-elevate) 6%, transparent);
    --rp-hover-strong: color-mix(in srgb, var(--rp-elevate) 11%, transparent);
    --rp-shadow-soft: color-mix(in srgb, var(--rp-shadow-color) var(--rp-shadow-strength), transparent);

    --rp-mono: ui-monospace, 'Cascadia Code', 'SF Mono', Consolas, 'Liberation Mono', monospace;
    --rp-radius: 12px;
    --rp-radius-sm: 8px;
    --rp-shadow: -16px 0 48px var(--rp-shadow-soft);
    --rp-transition: 0.22s cubic-bezier(0.4, 0, 0.2, 1);
  }

  /* The host carries an inline \`all: initial\`, which beats the :host rule
     above, so the font has to be set on the top-level elements themselves. */
  #rp-panel, #rp-fab, .rp-toast {
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  }

  /* ── FAB — the app icon, floating ── */
  #rp-fab {
    position: fixed;
    /* ui/fab.js places it with 'translate'. */
    top: 0;
    left: 0;
    width: 52px;
    height: 52px;
    padding: 0;
    border-radius: 16px;
    background: linear-gradient(135deg, var(--rp-accent) 0%, var(--rp-accent-2) 100%);
    border: none;
    cursor: grab;
    touch-action: none;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow:
      0 8px 24px var(--rp-accent-glow),
      0 2px 8px color-mix(in srgb, var(--rp-shadow-color) 35%, transparent);
    z-index: 2147483646;
    transition:
      translate 0.3s cubic-bezier(0.18, 0.89, 0.32, 1.28),
      transform var(--rp-transition), box-shadow var(--rp-transition), opacity var(--rp-transition);
    user-select: none;
  }

  #rp-fab:hover { transform: translateY(-3px) rotate(-6deg); }
  #rp-fab:active { transform: scale(0.94); }
  #rp-fab:focus-visible { outline: 3px solid color-mix(in srgb, var(--rp-accent) 45%, transparent); outline-offset: 3px; }

  /* Follows the pointer exactly; only the lift animates. */
  #rp-fab.dragging {
    cursor: grabbing;
    transform: scale(1.12);
    opacity: 0.92;
    will-change: translate;
    transition: transform var(--rp-transition), opacity var(--rp-transition);
  }
  #rp-fab.dragging .rp-fab-pulse { visibility: hidden; }

  @media (prefers-reduced-motion: reduce) {
    #rp-fab { transition: opacity var(--rp-transition); }
  }

  #rp-fab.hidden {
    opacity: 0;
    pointer-events: none;
    transform: scale(0.7) translateY(10px);
  }

  #rp-fab svg { width: 28px; height: 28px; }
  .rp-fab-bubble { fill: var(--rp-on-accent); }
  .rp-fab-plane { fill: var(--rp-accent); }
  .rp-fab-plane-2 { fill: var(--rp-accent-2); }

  #rp-fab .rp-fab-pulse {
    position: absolute;
    inset: -4px;
    border-radius: 19px;
    border: 2px solid var(--rp-accent);
    opacity: 0;
    pointer-events: none;
  }

  /* Only animates on hover/focus, never for the lifetime of the tab. */
  @media (prefers-reduced-motion: no-preference) {
    #rp-fab:hover .rp-fab-pulse,
    #rp-fab:focus-visible .rp-fab-pulse {
      animation: rp-pulse 2.6s ease-out infinite;
    }
  }

  @keyframes rp-pulse {
    0%   { transform: scale(1);    opacity: 0.6; }
    100% { transform: scale(1.35); opacity: 0; }
  }

  /* ── PANEL ── */
  #rp-panel {
    position: fixed;
    top: 0;
    right: 0;
    width: 384px;
    max-width: 100vw;
    height: 100dvh;
    background:
      radial-gradient(120% 40% at 50% -8%, color-mix(in srgb, var(--rp-accent) 12%, transparent), transparent 60%),
      var(--rp-bg);
    border-left: 1px solid var(--rp-border);
    box-shadow: var(--rp-shadow);
    z-index: 2147483645;
    display: flex;
    flex-direction: column;
    transform: translateX(105%);
    transition: transform 0.38s cubic-bezier(0.32, 0.72, 0.25, 1);
    overflow: hidden;
    color: var(--rp-text);
    font-size: 13px;
    line-height: 1.45;
    /* The panel's layout, style and paint are its own business — nothing inside
       it may force the host page to recalculate. */
    contain: layout style paint;
  }

  #rp-panel.open { transform: translateX(0); }

  /* ── Header: the boarding pass ── */
  .rp-panel-header {
    padding: 14px 14px 4px;
    flex-shrink: 0;
  }

  .rp-pass {
    --rp-stub: 56px;
    display: flex;
    border-radius: 14px;
    background: linear-gradient(120deg, color-mix(in srgb, var(--rp-accent) 82%, white) 0%, var(--rp-accent) 55%, var(--rp-accent-2) 100%);
    color: var(--rp-on-accent);
    box-shadow: 0 8px 22px color-mix(in srgb, var(--rp-accent) 20%, transparent);
    /* Two bites out of the ticket where the stub tears off. */
    -webkit-mask:
      radial-gradient(circle 8px at calc(100% - var(--rp-stub)) 0, #0000 98%, #000) top / 100% 51% no-repeat,
      radial-gradient(circle 8px at calc(100% - var(--rp-stub)) 100%, #0000 98%, #000) bottom / 100% 51% no-repeat;
            mask:
      radial-gradient(circle 8px at calc(100% - var(--rp-stub)) 0, #0000 98%, #000) top / 100% 51% no-repeat,
      radial-gradient(circle 8px at calc(100% - var(--rp-stub)) 100%, #0000 98%, #000) bottom / 100% 51% no-repeat;
  }

  .rp-pass-main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 13px 12px 13px 13px;
  }

  /* The mark sits straight on the pass: a dark bubble carrying an accent plane,
     the same as the floating button. */
  .rp-panel-logo {
    width: 38px;
    height: 38px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
  }

  .rp-panel-logo svg.rp-logo-mark { width: 36px; height: 36px; }
  .rp-logo-bubble { fill: var(--rp-on-accent); }
  .rp-logo-plane { fill: var(--rp-accent); }
  .rp-logo-plane-2 { fill: var(--rp-accent-2); }

  .rp-panel-title { min-width: 0; }

  .rp-panel-title h2 {
    font-size: 16px;
    font-weight: 800;
    letter-spacing: -0.2px;
    line-height: 1.15;
  }

  .rp-panel-title span {
    display: block;
    font-size: 11.5px;
    font-weight: 500;
    opacity: 0.72;
    margin-top: 2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* The stub is the close button. */
  .rp-close-btn {
    width: var(--rp-stub);
    flex-shrink: 0;
    border: 0;
    border-left: 2px dashed color-mix(in srgb, var(--rp-on-accent) 30%, transparent);
    background: transparent;
    color: var(--rp-on-accent);
    cursor: pointer;
    display: grid;
    place-items: center;
    transition: background-color var(--rp-transition);
  }

  .rp-close-btn:hover { background: color-mix(in srgb, var(--rp-on-accent) 10%, transparent); }
  .rp-close-btn:focus-visible { outline: 2px solid var(--rp-on-accent); outline-offset: -4px; }

  .rp-close-btn svg {
    width: 16px;
    height: 16px;
    stroke: currentColor;
    fill: none;
    stroke-width: 2.4;
    stroke-linecap: round;
  }

  /* ── Body & footer ── */
  .rp-panel-body-area { flex: 1; min-height: 0; }
  .rp-panel-body { padding: 10px 14px 16px; }

  .rp-panel-footer {
    padding: 10px 14px 14px;
    border-top: 1px solid var(--rp-border);
    flex-shrink: 0;
    background: var(--rp-bg);
  }

  /* ── Shared pieces ── */

  /* Small section heading, sentence case. */
  .rp-section-label,
  .rp-replies-header {
    display: block;
    font-size: 12px;
    font-weight: 700;
    color: var(--rp-muted);
    margin: 0 2px 8px;
  }

  .rp-summary-block .rp-section-label { margin: 0 0 4px; color: var(--rp-text); font-size: 13px; }

  /* Monospace value chip, as in the popup. */
  .rp-chip,
  .rp-reply-card-badge {
    flex-shrink: 0;
    min-width: 38px;
    padding: 3px 8px;
    border-radius: 7px;
    text-align: center;
    font-family: var(--rp-mono);
    font-size: 12.5px;
    font-weight: 700;
    color: var(--rp-accent);
    border: 1px solid color-mix(in srgb, var(--rp-accent) 40%, transparent);
    background: color-mix(in srgb, var(--rp-accent) 10%, transparent);
  }

  @keyframes rp-fade-in {
    from { opacity: 0; transform: translateY(6px); }
    to   { opacity: 1; transform: translateY(0); }
  }

  /* ── Loading: a radar sweep ── */
  .rp-state-loading {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 16px;
    min-height: 260px;
    padding: 40px 20px;
    text-align: center;
  }

  .rp-radar {
    position: relative;
    width: 76px;
    height: 76px;
    border-radius: 50%;
    border: 1px solid color-mix(in srgb, var(--rp-accent) 35%, transparent);
    background: radial-gradient(circle, color-mix(in srgb, var(--rp-accent) 8%, transparent) 0%, transparent 70%);
  }

  .rp-radar::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: radial-gradient(circle, transparent 23px, color-mix(in srgb, var(--rp-accent) 20%, transparent) 23px, transparent 24px);
  }

  .rp-radar::after {
    content: '';
    position: absolute;
    inset: 1px;
    border-radius: 50%;
    background: conic-gradient(from 0deg, color-mix(in srgb, var(--rp-accent) 50%, transparent), transparent 90deg);
  }

  @media (prefers-reduced-motion: no-preference) {
    .rp-radar::after { animation: rp-sweep 1.6s linear infinite; }
    .rp-radar-blip { animation: rp-blip 1.6s ease-out infinite; }
  }

  @keyframes rp-sweep { to { transform: rotate(360deg); } }

  .rp-radar-blip {
    position: absolute;
    top: 24%;
    left: 62%;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--rp-accent);
    box-shadow: 0 0 8px var(--rp-accent);
  }

  @keyframes rp-blip {
    0%, 20% { opacity: 0; }
    30%     { opacity: 1; }
    100%    { opacity: 0; }
  }

  .rp-loading-label { font-size: 14px; font-weight: 700; color: var(--rp-text); }
  .rp-loading-sub { font-size: 12px; color: var(--rp-muted); margin-top: -8px; }

  /* ── Results ── */
  .rp-reply-status {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid var(--rp-border);
    margin-bottom: 10px;
    animation: rp-fade-in 0.3s ease;
    background: color-mix(in srgb, var(--rp-surface) 85%, transparent);
  }

  .rp-reply-status.needed     { background: color-mix(in srgb, var(--rp-success) 9%, var(--rp-surface)); border-color: color-mix(in srgb, var(--rp-success) 30%, transparent); }
  .rp-reply-status.optional   { background: color-mix(in srgb, var(--rp-warn) 9%, var(--rp-surface));    border-color: color-mix(in srgb, var(--rp-warn) 30%, transparent); }
  .rp-reply-status.not-needed { background: color-mix(in srgb, var(--rp-error) 8%, var(--rp-surface));   border-color: color-mix(in srgb, var(--rp-error) 28%, transparent); }

  .rp-reply-status .rp-status-icon { width: 19px; height: 19px; flex-shrink: 0; margin-top: 1px; stroke: currentColor; }
  .needed .rp-status-icon     { color: var(--rp-success); }
  .optional .rp-status-icon   { color: var(--rp-warn); }
  .not-needed .rp-status-icon { color: var(--rp-error); }

  .rp-reply-status .rp-status-text { font-size: 12.5px; color: var(--rp-muted); line-height: 1.5; }
  .rp-reply-status .rp-status-text strong { display: block; font-size: 13.5px; font-weight: 700; color: var(--rp-text); margin-bottom: 1px; }

  /* Shown when the chat had less rendered history than asked for. */
  .rp-history-note {
    margin: 0 0 10px;
    padding: 9px 12px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--rp-warn) 10%, transparent);
    color: var(--rp-muted);
    font-size: 12px;
    line-height: 1.5;
  }

  .rp-summary-block {
    background: color-mix(in srgb, var(--rp-surface) 85%, transparent);
    border: 1px solid var(--rp-border);
    border-radius: 12px;
    padding: 12px 14px;
    margin-bottom: 14px;
    animation: rp-fade-in 0.3s ease;
  }

  .rp-summary-text { font-size: 12.5px; color: var(--rp-muted); line-height: 1.55; }

  .rp-replies-header { margin-top: 2px; }

  .rp-reply-card {
    position: relative;
    display: grid;
    grid-template-columns: auto 1fr;
    column-gap: 11px;
    background: color-mix(in srgb, var(--rp-surface) 85%, transparent);
    border: 1px solid var(--rp-border);
    border-radius: 12px;
    padding: 12px 13px;
    margin-bottom: 9px;
    transition: border-color var(--rp-transition), box-shadow var(--rp-transition);
    animation: rp-card-in 0.3s cubic-bezier(0.4, 0, 0.2, 1) both;
  }

  .rp-reply-card:nth-child(2) { animation-delay: 0.04s; }
  .rp-reply-card:nth-child(3) { animation-delay: 0.08s; }

  @keyframes rp-card-in {
    from { opacity: 0; transform: translateY(8px); }
    to   { opacity: 1; transform: translateY(0); }
  }

  .rp-reply-card:hover {
    border-color: color-mix(in srgb, var(--rp-accent) 40%, transparent);
    box-shadow: 0 6px 18px var(--rp-shadow-soft);
  }

  .rp-reply-card-badge { grid-row: 1 / span 2; align-self: start; min-width: 34px; font-size: 11.5px; }

  .rp-reply-card-text { font-size: 13.5px; color: var(--rp-text); line-height: 1.5; }

  .rp-reply-card-actions { display: flex; gap: 6px; margin-top: 10px; }

  /* ── Buttons ── */
  .rp-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    border: 1px solid transparent;
    transition: background-color var(--rp-transition), color var(--rp-transition), filter var(--rp-transition), transform var(--rp-transition);
    user-select: none;
    font-family: inherit;
  }

  .rp-btn:active { transform: scale(0.96); }
  .rp-btn:focus-visible { outline: 2px solid var(--rp-accent); outline-offset: 2px; }

  .rp-btn-primary { background: var(--rp-accent); color: var(--rp-on-accent); }
  .rp-btn-primary:hover { filter: brightness(1.07); }

  .rp-btn-ghost { background: transparent; color: var(--rp-muted); border-color: var(--rp-border); }
  .rp-btn-ghost:hover { background: var(--rp-hover); color: var(--rp-text); }

  .rp-btn-success {
    background: color-mix(in srgb, var(--rp-success) 14%, transparent);
    color: var(--rp-success);
    border-color: color-mix(in srgb, var(--rp-success) 28%, transparent);
  }

  .rp-btn svg,
  .rp-generate-more-btn svg {
    width: 13px;
    height: 13px;
    stroke: currentColor;
    fill: none;
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
    flex-shrink: 0;
  }

  .rp-generate-more-btn {
    width: 100%;
    padding: 11px;
    border-radius: 10px;
    font: inherit;
    font-size: 13px;
    font-weight: 700;
    background: var(--rp-surface);
    color: var(--rp-text);
    border: 1px solid var(--rp-border-strong);
    cursor: pointer;
    transition: background-color var(--rp-transition), border-color var(--rp-transition), color var(--rp-transition);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }

  .rp-generate-more-btn:hover:not(:disabled) {
    border-color: var(--rp-accent);
    color: var(--rp-accent);
  }

  .rp-generate-more-btn:disabled { opacity: 0.5; cursor: progress; }

  /* ── Error ── */
  .rp-error-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 10px;
    padding: 44px 20px;
    animation: rp-fade-in 0.3s ease;
  }

  .rp-error-icon {
    width: 48px;
    height: 48px;
    border-radius: 14px;
    background: color-mix(in srgb, var(--rp-error) 12%, transparent);
    display: grid;
    place-items: center;
    color: var(--rp-error);
  }

  .rp-error-icon svg { width: 24px; height: 24px; stroke: currentColor; fill: none; stroke-width: 2; stroke-linecap: round; }
  .rp-error-title { font-size: 15px; font-weight: 800; color: var(--rp-text); }
  .rp-error-desc { font-size: 13px; color: var(--rp-muted); line-height: 1.55; max-width: 290px; }

  .rp-draft-anyway {
    background: none;
    border: none;
    color: var(--rp-accent);
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    padding: 4px 0;
    font-family: inherit;
    text-decoration: underline;
    text-decoration-color: transparent;
    text-underline-offset: 3px;
    transition: text-decoration-color var(--rp-transition);
  }

  .rp-draft-anyway:hover { text-decoration-color: var(--rp-accent); }

  /* ── Toast ── */
  .rp-toast {
    position: fixed;
    bottom: 94px;
    right: 28px;
    background: var(--rp-surface);
    border: 1px solid var(--rp-border-strong);
    border-radius: 10px;
    padding: 10px 15px;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--rp-text);
    box-shadow: 0 10px 28px var(--rp-shadow-soft);
    z-index: 2147483647;
    animation: rp-toast-in 0.25s ease forwards;
  }

  @keyframes rp-toast-in {
    from { opacity: 0; transform: translateY(8px); }
    to   { opacity: 1; transform: translateY(0); }
  }

  .rp-toast.fade-out { animation: rp-toast-out 0.3s ease forwards; }

  @keyframes rp-toast-out { to { opacity: 0; transform: translateY(8px); } }

  /* Divider before each "generate more" batch */
  .rp-batch-divider {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 14px 2px 10px;
    font-size: 11.5px;
    font-weight: 700;
    color: var(--rp-dim);
  }

  .rp-batch-divider::before,
  .rp-batch-divider::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--rp-border);
  }

  /* ── Launch screen ── */
  .rp-config { animation: rp-fade-in 0.3s ease; }

  .rp-field {
    background: color-mix(in srgb, var(--rp-surface) 85%, transparent);
    border: 1px solid var(--rp-border);
    border-radius: 12px;
    padding: 12px 14px 14px;
    margin-bottom: 10px;
  }

  .rp-field-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 11px;
  }

  .rp-field-text { min-width: 0; }
  .rp-field-title { display: block; font-size: 13.5px; font-weight: 700; color: var(--rp-text); }
  .rp-field-hint { font-size: 11.5px; color: var(--rp-muted); margin-top: 1px; }

  .rp-field .mp-trigger { background: var(--rp-bg); }

  .rp-slider {
    -webkit-appearance: none;
    appearance: none;
    display: block;
    width: 100%;
    height: 5px;
    border-radius: 999px;
    background: var(--rp-bg);
    background-image: linear-gradient(90deg, var(--rp-accent), var(--rp-accent-2));
    background-repeat: no-repeat;
    background-size: 40% 100%;
    outline: none;
    cursor: pointer;
  }

  .rp-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 17px;
    height: 17px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--rp-accent) 12%, white);
    border: 3px solid var(--rp-accent-2);
    box-shadow: 0 2px 6px color-mix(in srgb, var(--rp-shadow-color) 40%, transparent);
    cursor: pointer;
    transition: transform var(--rp-transition);
  }

  .rp-slider::-webkit-slider-thumb:hover { transform: scale(1.1); }
  .rp-slider:focus-visible::-webkit-slider-thumb {
    box-shadow: 0 0 0 4px color-mix(in srgb, var(--rp-accent) 28%, transparent);
  }

  .rp-textarea {
    display: block;
    width: 100%;
    resize: none;
    background: var(--rp-bg);
    border: 1px solid var(--rp-border);
    border-radius: var(--rp-radius-sm);
    padding: 9px 11px;
    color: var(--rp-text);
    font-family: inherit;
    font-size: 12.5px;
    line-height: 1.5;
    transition: border-color var(--rp-transition), box-shadow var(--rp-transition);
  }

  .rp-textarea::placeholder { color: var(--rp-dim); }

  .rp-textarea:focus {
    outline: none;
    border-color: var(--rp-accent);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--rp-accent) 16%, transparent);
  }

  .rp-launch-btn {
    width: 100%;
    justify-content: center;
    padding: 12px 14px;
    margin-top: 4px;
    border-radius: 12px;
    font-size: 14px;
  }

  .rp-launch-btn svg { width: 16px; height: 16px; }

  /* The time estimate rides in the button, as a chip. */
  .rp-launch-est {
    margin-left: auto;
    padding: 2px 7px;
    border-radius: 6px;
    font-family: var(--rp-mono);
    font-size: 11px;
    font-weight: 700;
    background: color-mix(in srgb, var(--rp-on-accent) 14%, transparent);
  }
`;
