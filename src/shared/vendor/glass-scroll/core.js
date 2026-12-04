// glass-scroll 0.2.0 — glass-scroll/core (framework-free), vendored unchanged from npm.
// https://www.npmjs.com/package/glass-scroll · MIT, see LICENSE alongside.
// src/core/dom.ts
var CLASS = {
  root: "gs-root",
  local: "gs-root--local",
  track: "gs-track",
  thumb: "gs-thumb",
  trackY: "gs-track--y",
  trackX: "gs-track--x",
  thumbY: "gs-thumb--y",
  thumbX: "gs-thumb--x",
  scroller: "gs-scroller",
  area: "gs-area"
};
var axes = (axis) => axis === "both" ? ["y", "x"] : [axis];
var join = (...names) => names.filter(Boolean).join(" ");
var make = (className) => {
  const el = document.createElement("div");
  el.className = className;
  return el;
};
var createOverlay = (root, axis, local, classNames = {}) => {
  var _a, _b;
  const external = Boolean(root);
  const rootEl = root ?? make(join(CLASS.root, local ? CLASS.local : void 0, classNames.root));
  const find = (cls) => rootEl.querySelector(`.${cls}`);
  const build = (trackCls, thumbCls, extraTrack, extraThumb) => {
    const existingTrack = find(trackCls);
    const existingThumb = find(thumbCls);
    if (existingTrack && existingThumb) return [existingTrack, existingThumb];
    const track = make(join(CLASS.track, trackCls, extraTrack));
    const thumb = make(join(CLASS.thumb, thumbCls, extraThumb));
    track.appendChild(thumb);
    rootEl.appendChild(track);
    return [track, thumb];
  };
  const [trackY, thumbY] = build(CLASS.trackY, CLASS.thumbY, classNames.track, classNames.thumb);
  const [trackX, thumbX] = build(CLASS.trackX, CLASS.thumbX, classNames.trackX, classNames.thumbX);
  rootEl.setAttribute("aria-hidden", "true");
  rootEl.dataset.axis = axis;
  (_a = rootEl.dataset).overflow ?? (_a.overflow = "false");
  (_b = rootEl.dataset).visible ?? (_b.visible = "false");
  return { root: rootEl, track: { y: trackY, x: trackX }, thumb: { y: thumbY, x: thumbX }, external };
};
var setData = (el, key, value) => {
  if (value === null) {
    el.removeAttribute(`data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`);
    return;
  }
  if (el.dataset[key] !== value) el.dataset[key] = value;
};

// src/core/metrics.ts
var clamp = (n, min, max) => n < min ? min : n > max ? max : n;
var thumbSize = (viewport, content, track, min) => {
  if (content <= 0 || track <= 0) return 0;
  const raw = viewport / content * track;
  return clamp(clamp(raw, min, Number.POSITIVE_INFINITY), 0, track);
};
var thumbOffset = (scroll, maxScroll, travel) => {
  if (maxScroll <= 0 || travel <= 0) return 0;
  return clamp(scroll, 0, maxScroll) / maxScroll * travel;
};
var dragToScroll = (pointerDelta, travel, maxScroll, startScroll) => {
  if (travel <= 0 || maxScroll <= 0) return clamp(startScroll, 0, Math.max(0, maxScroll));
  return clamp(startScroll + pointerDelta / travel * maxScroll, 0, maxScroll);
};
var computeAxis = ({ viewport, content, track, scroll, minThumb }) => {
  const maxScroll = Math.max(0, content - viewport);
  const overflow = maxScroll >= 1;
  if (!overflow) return { overflow, maxScroll: 0, thumb: 0, travel: 0, offset: 0 };
  const thumb = thumbSize(viewport, content, track, minThumb);
  const travel = Math.max(0, track - thumb);
  const offset = thumbOffset(scroll, maxScroll, travel);
  return { overflow, maxScroll, thumb, travel, offset };
};

// src/core/observers.ts
var observeContent = (target, callback) => {
  if (typeof ResizeObserver === "undefined") return () => void 0;
  const resize = new ResizeObserver(callback);
  const observed = /* @__PURE__ */ new Set();
  const observe = (el) => {
    if (observed.has(el)) return;
    observed.add(el);
    resize.observe(el);
  };
  const observeChildren = (parent) => {
    for (const child of Array.from(parent.children)) observe(child);
  };
  const host = target ?? document.body;
  observe(host);
  if (!target) observe(document.documentElement);
  observeChildren(host);
  let mutation = null;
  if (typeof MutationObserver !== "undefined") {
    mutation = new MutationObserver((records) => {
      let changed = false;
      for (const record of records) {
        for (const node of Array.from(record.addedNodes)) {
          if (node instanceof Element) {
            observe(node);
            changed = true;
          }
        }
        for (const node of Array.from(record.removedNodes)) {
          if (node instanceof Element && observed.has(node)) {
            observed.delete(node);
            resize.unobserve(node);
            changed = true;
          }
        }
      }
      if (changed) callback();
    });
    mutation.observe(host, { childList: true });
  }
  return () => {
    resize.disconnect();
    mutation?.disconnect();
    observed.clear();
  };
};

// src/core/registry.ts
var subscribers = /* @__PURE__ */ new Set();
var attached = false;
var handlePointerMove = (event) => {
  for (const sub of subscribers) sub.onPointerMove?.(event);
};
var handleResize = () => {
  for (const sub of subscribers) sub.onResize?.();
};
var attach = () => {
  if (attached || typeof document === "undefined") return;
  attached = true;
  document.addEventListener("pointermove", handlePointerMove, { passive: true });
  window.addEventListener("resize", handleResize, { passive: true });
};
var detach = () => {
  if (!attached) return;
  attached = false;
  document.removeEventListener("pointermove", handlePointerMove);
  window.removeEventListener("resize", handleResize);
};
var subscribe = (sub) => {
  subscribers.add(sub);
  attach();
  return () => {
    subscribers.delete(sub);
    if (subscribers.size === 0) detach();
  };
};

// src/core/controller.ts
var EMPTY = { overflow: false, maxScroll: 0, thumb: 0, travel: 0, offset: 0 };
var isWindow = (t) => typeof t.nodeType !== "number";
var noop = () => void 0;
var inert = (root) => ({
  update: noop,
  reveal: noop,
  scrollTo: noop,
  setOptions: noop,
  destroy: noop,
  root,
  isOverflowing: { x: false, y: false }
});
var resolve = (o, win) => ({
  axis: o.axis ?? (win ? "both" : "y"),
  autoHide: o.autoHide ?? true,
  hideDelay: o.hideDelay ?? 1100,
  edgeReveal: o.edgeReveal ?? 44,
  minThumbSize: o.minThumbSize ?? 44,
  trackClick: o.trackClick ?? "none",
  revealOnMount: o.revealOnMount ?? !win,
  onVisibilityChange: o.onVisibilityChange
});
var documentScroller = () => {
  const docEl = document.documentElement;
  return {
    events: window,
    scrollPos: () => ({ x: window.scrollX, y: window.scrollY }),
    viewport: () => ({ x: docEl.clientWidth, y: docEl.clientHeight }),
    content: () => ({ x: docEl.scrollWidth, y: docEl.scrollHeight }),
    scrollTo: (o) => {
      window.scrollTo(o);
    },
    bounds: () => ({ left: 0, top: 0, right: docEl.clientWidth, bottom: docEl.clientHeight })
  };
};
var elementScroller = (el) => ({
  events: el,
  scrollPos: () => ({ x: el.scrollLeft, y: el.scrollTop }),
  viewport: () => ({ x: el.clientWidth, y: el.clientHeight }),
  content: () => ({ x: el.scrollWidth, y: el.scrollHeight }),
  scrollTo: (o) => {
    el.scrollTo(o);
  },
  bounds: () => el.getBoundingClientRect()
});
function createGlassScroll(target, options = {}) {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return inert(options.root ?? null);
  }
  const win = isWindow(target);
  const el = win ? null : target;
  let raw = { ...options };
  let opts = resolve(raw, win);
  const scroller = el ? elementScroller(el) : documentScroller();
  const parts = createOverlay(options.root, opts.axis, !win, options.classNames);
  const { root, track, thumb } = parts;
  if (!parts.external) {
    const container = options.container ?? el?.parentElement ?? document.body;
    container.appendChild(root);
  }
  setData(root, "trackClick", opts.trackClick);
  const overflowing = { x: false, y: false };
  let frame = 0;
  let hideTimer;
  let hovering = false;
  let dragging = null;
  let visible = false;
  let destroyed = false;
  let endDrag = null;
  const { scrollPos, viewport, content } = scroller;
  const read = () => {
    const active = axes(opts.axis);
    const pos = scrollPos();
    const vp = viewport();
    const ct = content();
    const minThumb = opts.minThumbSize;
    const y = active.includes("y") ? computeAxis({ viewport: vp.y, content: ct.y, track: track.y.clientHeight, scroll: pos.y, minThumb }) : EMPTY;
    const x = active.includes("x") ? computeAxis({ viewport: vp.x, content: ct.x, track: track.x.clientWidth, scroll: pos.x, minThumb }) : EMPTY;
    return { x, y };
  };
  const write = (m) => {
    const changed = overflowing.x !== m.x.overflow || overflowing.y !== m.y.overflow;
    overflowing.x = m.x.overflow;
    overflowing.y = m.y.overflow;
    setData(root, "overflow", String(m.x.overflow || m.y.overflow));
    setData(root, "overflowX", String(m.x.overflow));
    setData(root, "overflowY", String(m.y.overflow));
    if (m.y.overflow) {
      thumb.y.style.height = `${m.y.thumb}px`;
      thumb.y.style.transform = `translate3d(0,${m.y.offset}px,0)`;
    }
    if (m.x.overflow) {
      thumb.x.style.width = `${m.x.thumb}px`;
      thumb.x.style.transform = `translate3d(${m.x.offset}px,0,0)`;
    }
    if (changed) schedule();
  };
  const update = () => {
    if (destroyed) return;
    write(read());
  };
  const schedule = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      update();
    });
  };
  const setVisible = (next) => {
    if (visible === next) return;
    visible = next;
    setData(root, "visible", String(next));
    opts.onVisibilityChange?.(next);
  };
  const clearHide = () => {
    if (hideTimer === void 0) return;
    clearTimeout(hideTimer);
    hideTimer = void 0;
  };
  const scheduleHide = () => {
    clearHide();
    if (!opts.autoHide || hovering || dragging) return;
    hideTimer = setTimeout(() => {
      hideTimer = void 0;
      setVisible(false);
    }, opts.hideDelay);
  };
  const reveal = () => {
    setVisible(true);
    scheduleHide();
  };
  const scrollTo = ({ top, left, behavior = "instant" }) => {
    const o = { behavior };
    if (top !== void 0) o.top = top;
    if (left !== void 0) o.left = left;
    scroller.scrollTo(o);
  };
  const onScroll = () => {
    schedule();
    reveal();
  };
  const onPointerMove = (e) => {
    if (dragging || opts.edgeReveal <= 0 || e.pointerType === "touch") return;
    if (!overflowing.x && !overflowing.y) return;
    const r = scroller.bounds();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    const nearY = overflowing.y && r.right - e.clientX <= opts.edgeReveal;
    const nearX = overflowing.x && r.bottom - e.clientY <= opts.edgeReveal;
    if (nearY || nearX) reveal();
  };
  const onEnter = () => {
    hovering = true;
    clearHide();
    setVisible(true);
    setData(root, "hovering", "true");
  };
  const onLeave = () => {
    hovering = false;
    setData(root, "hovering", null);
    scheduleHide();
  };
  const startDrag = (axis) => (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const m = read()[axis];
    if (!m.overflow) return;
    e.preventDefault();
    endDrag?.();
    const th = thumb[axis];
    const startPointer = axis === "y" ? e.clientY : e.clientX;
    const startScroll = scrollPos()[axis];
    const { travel, maxScroll } = m;
    dragging = axis;
    setData(root, "dragging", axis);
    clearHide();
    setVisible(true);
    try {
      th.setPointerCapture(e.pointerId);
    } catch {
    }
    const move = (ev) => {
      const delta = (axis === "y" ? ev.clientY : ev.clientX) - startPointer;
      const next = dragToScroll(delta, travel, maxScroll, startScroll);
      scrollTo(axis === "y" ? { top: next } : { left: next });
      const offset = next / maxScroll * travel;
      th.style.transform = axis === "y" ? `translate3d(0,${offset}px,0)` : `translate3d(${offset}px,0,0)`;
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      try {
        th.releasePointerCapture(e.pointerId);
      } catch {
      }
      endDrag = null;
      dragging = null;
      setData(root, "dragging", null);
      scheduleHide();
    };
    endDrag = end;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };
  const onTrackDown = (axis) => (e) => {
    if (opts.trackClick === "none" || e.target !== track[axis]) return;
    const m = read()[axis];
    if (!m.overflow) return;
    e.preventDefault();
    const rect = track[axis].getBoundingClientRect();
    const pointer = axis === "y" ? e.clientY - rect.top : e.clientX - rect.left;
    const current = scrollPos()[axis];
    let next;
    if (opts.trackClick === "page") {
      const direction = pointer > m.offset ? 1 : -1;
      next = current + direction * viewport()[axis];
    } else {
      next = (pointer - m.thumb / 2) / m.travel * m.maxScroll;
    }
    next = clamp(next, 0, m.maxScroll);
    scrollTo(axis === "y" ? { top: next, behavior: "smooth" } : { left: next, behavior: "smooth" });
    reveal();
  };
  scroller.events.addEventListener("scroll", onScroll, { passive: true });
  const unsubscribe = subscribe({ onPointerMove, onResize: schedule });
  const unobserve = observeContent(el, schedule);
  const handlers = ["y", "x"].map((axis) => [axis, startDrag(axis), onTrackDown(axis)]);
  for (const [axis, drag, trackDown] of handlers) {
    thumb[axis].addEventListener("pointerenter", onEnter);
    thumb[axis].addEventListener("pointerleave", onLeave);
    thumb[axis].addEventListener("pointerdown", drag);
    track[axis].addEventListener("pointerdown", trackDown);
  }
  update();
  if (!opts.autoHide) setVisible(true);
  else if (opts.revealOnMount) reveal();
  const setOptions = (next) => {
    raw = { ...raw, ...next };
    opts = resolve(raw, win);
    setData(root, "axis", opts.axis);
    setData(root, "trackClick", opts.trackClick);
    if (!opts.autoHide) {
      clearHide();
      setVisible(true);
    } else {
      scheduleHide();
    }
    update();
  };
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    clearHide();
    endDrag?.();
    unsubscribe();
    unobserve();
    scroller.events.removeEventListener("scroll", onScroll);
    for (const [axis, drag, trackDown] of handlers) {
      thumb[axis].removeEventListener("pointerenter", onEnter);
      thumb[axis].removeEventListener("pointerleave", onLeave);
      thumb[axis].removeEventListener("pointerdown", drag);
      track[axis].removeEventListener("pointerdown", trackDown);
    }
    if (parts.external) {
      setData(root, "overflow", "false");
      setData(root, "visible", "false");
    } else {
      root.remove();
    }
  };
  return {
    update,
    reveal,
    scrollTo,
    setOptions,
    destroy,
    root,
    isOverflowing: overflowing
  };
}

// src/core/styles.ts
var base = {
  thumbSize: 6,
  thumbSizeHover: 8,
  thumbRadius: 9999,
  thumbBlur: 4,
  trackSize: 12,
  edgeOffset: 3,
  zIndex: 9998,
  fadeDuration: "300ms",
  growDuration: "180ms",
  ease: "ease",
  nativeGutter: 10
};
var presets = {
  glass: {
    ...base,
    thumbBg: "rgba(130, 132, 140, 0.55)",
    thumbBgHover: "rgba(130, 132, 140, 0.75)",
    thumbBgActive: "rgba(130, 132, 140, 0.9)",
    thumbShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.35), 0 1px 3px rgba(0, 0, 0, 0.18)",
    trackBg: "transparent",
    dark: {
      thumbBg: "rgba(205, 207, 217, 0.32)",
      thumbBgHover: "rgba(205, 207, 217, 0.55)",
      thumbBgActive: "rgba(205, 207, 217, 0.7)",
      thumbShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.12), 0 1px 3px rgba(0, 0, 0, 0.4)",
      trackBg: "transparent"
    }
  },
  minimal: {
    ...base,
    thumbSize: 4,
    thumbSizeHover: 6,
    thumbBlur: 0,
    thumbBg: "rgba(0, 0, 0, 0.28)",
    thumbBgHover: "rgba(0, 0, 0, 0.45)",
    thumbBgActive: "rgba(0, 0, 0, 0.6)",
    thumbShadow: "none",
    trackBg: "transparent",
    dark: {
      thumbBg: "rgba(255, 255, 255, 0.24)",
      thumbBgHover: "rgba(255, 255, 255, 0.4)",
      thumbBgActive: "rgba(255, 255, 255, 0.55)",
      thumbShadow: "none",
      trackBg: "transparent"
    }
  },
  solid: {
    ...base,
    thumbSize: 8,
    thumbSizeHover: 10,
    thumbBlur: 0,
    thumbRadius: 6,
    thumbBg: "rgb(99, 102, 241)",
    thumbBgHover: "rgb(79, 82, 221)",
    thumbBgActive: "rgb(67, 56, 202)",
    thumbShadow: "none",
    trackBg: "rgba(0, 0, 0, 0.06)",
    dark: {
      thumbBg: "rgb(129, 140, 248)",
      thumbBgHover: "rgb(165, 180, 252)",
      thumbBgActive: "rgb(199, 210, 254)",
      thumbShadow: "none",
      trackBg: "rgba(255, 255, 255, 0.08)"
    }
  }
};
var defineTheme = (theme) => theme;
var resolveTheme = (preset = "glass", theme = {}) => {
  const p = presets[preset];
  const { dark, ...rest } = theme;
  return { ...p, ...rest, dark: { ...p.dark, ...dark } };
};
var COLOR_KEYS = [
  "thumbBg",
  "thumbBgHover",
  "thumbBgActive",
  "thumbShadow",
  "trackBg"
];
var kebab = (key) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
var varName = (key, dark = false) => `--gs-${kebab(key)}${dark ? "-dark" : ""}`;
var toCSSValue = (key, value) => {
  if (typeof value === "number") return key === "zIndex" ? String(value) : `${value}px`;
  return String(value);
};
var themeToVars = (theme) => {
  const vars = {};
  const { dark, ...rest } = theme;
  for (const [key, value] of Object.entries(rest)) {
    if (value !== void 0) vars[varName(key)] = toCSSValue(key, value);
  }
  if (dark) {
    for (const [key, value] of Object.entries(dark)) {
      if (value !== void 0) vars[varName(key, true)] = toCSSValue(key, value);
    }
  }
  return vars;
};
var serialise = (vars) => Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(";");
var mapping = (dark) => COLOR_KEYS.map((k) => `--_gs-${kebab(k)}:var(${varName(k, dark)})`).join(";");
var DEFAULT_EXCLUDE = '.no-glass, [data-glass-scroll="off"]';
var DEFAULT_HIDE_NATIVE = '.no-scrollbar, [data-glass-scroll="hidden"]';
var DEFAULT_DARK_SELECTOR = '.dark, [data-theme="dark"]';
var DEFAULT_LIGHT_SELECTOR = '.light, [data-theme="light"]';
var R = ".gs-root";
var T = ".gs-thumb";
var grow = (size, edge) => `${size}:var(--gs-thumb-size-hover);${edge}:calc(var(--gs-edge-offset) - (var(--gs-thumb-size-hover) - var(--gs-thumb-size)) / 2)`;
var transition = (size, edge) => `transition:${size} var(--gs-grow-duration) var(--gs-ease),${edge} var(--gs-grow-duration) var(--gs-ease),background-color var(--gs-grow-duration) var(--gs-ease),box-shadow var(--gs-grow-duration) var(--gs-ease)`;
var overlayCSS = () => [
  // Root: an inert, full-size layer. Only the thumb re-enables pointer events.
  `${R}{position:fixed;inset:0;z-index:var(--gs-z-index);pointer-events:none;opacity:0;transition:opacity var(--gs-fade-duration) var(--gs-ease);contain:strict;box-sizing:border-box}`,
  `${R}--local{position:absolute;z-index:30}`,
  `${R}[data-overflow="true"][data-visible="true"]{opacity:1}`,
  `${R}[data-disabled="true"]{display:none}`,
  // Tracks: channels the thumbs run in. They paint nothing unless --gs-track-bg is set.
  `.gs-track{position:absolute;background:var(--_gs-track-bg);box-sizing:border-box}`,
  `.gs-track--y{top:0;right:0;bottom:0;width:var(--gs-track-size)}`,
  `.gs-track--x{left:0;right:0;bottom:0;height:var(--gs-track-size)}`,
  `${R}[data-overflow-x="true"][data-axis="both"] .gs-track--y{bottom:var(--gs-track-size)}`,
  `${R}[data-overflow-y="true"][data-axis="both"] .gs-track--x{right:var(--gs-track-size)}`,
  `${R}[data-overflow-y="false"] .gs-track--y,${R}[data-axis="x"] .gs-track--y{visibility:hidden}`,
  `${R}[data-overflow-x="false"] .gs-track--x,${R}[data-axis="y"] .gs-track--x{visibility:hidden}`,
  `${R}[data-track-click="page"][data-visible="true"] .gs-track,${R}[data-track-click="jump"][data-visible="true"] .gs-track{pointer-events:auto}`,
  // Thumb: JS owns transform and the along-axis size; CSS owns everything else.
  `${T}{position:absolute;border-radius:var(--gs-thumb-radius);background:var(--_gs-thumb-bg);box-shadow:var(--_gs-thumb-shadow);-webkit-backdrop-filter:blur(var(--gs-thumb-blur));backdrop-filter:blur(var(--gs-thumb-blur));pointer-events:auto;cursor:grab;will-change:transform;touch-action:none;box-sizing:border-box}`,
  `${T}::before,${T}::after{content:none!important}`,
  `${T}--y{top:0;right:var(--gs-edge-offset);width:var(--gs-thumb-size);${transition("width", "right")}}`,
  `${T}--x{left:0;bottom:var(--gs-edge-offset);height:var(--gs-thumb-size);${transition("height", "bottom")}}`,
  `${T}:hover{background:var(--_gs-thumb-bg-hover)}`,
  `${T}--y:hover,${R}[data-dragging="y"] ${T}--y{${grow("width", "right")}}`,
  `${T}--x:hover,${R}[data-dragging="x"] ${T}--x{${grow("height", "bottom")}}`,
  `${R}[data-dragging] ${T}{cursor:grabbing}`,
  `${R}[data-dragging="y"] ${T}--y,${R}[data-dragging="x"] ${T}--x{background:var(--_gs-thumb-bg-active)}`,
  // Scroll area: positioned wrapper + scroller with its native bar hidden.
  `.gs-area{position:relative;display:flex;flex-direction:column;overflow:hidden;min-height:0;min-width:0}`,
  `.gs-scroller{flex:1 1 auto;min-height:0;min-width:0;overflow:auto;scrollbar-width:none;-ms-overflow-style:none}`,
  `.gs-scroller::-webkit-scrollbar{display:none;width:0;height:0}`,
  `.gs-area[data-axis="y"] .gs-scroller{overflow-x:hidden}`,
  `.gs-area[data-axis="x"] .gs-scroller{overflow-y:hidden}`,
  // Motion and contrast preferences.
  `@media (prefers-reduced-motion:reduce){${R},${T}{transition:none}}`,
  `@media (forced-colors:active){${R}{display:none}}`
].join("\n");
var documentHideCSS = () => [
  `html{scrollbar-width:none}`,
  `:where(*:not(html)){scrollbar-width:auto;scrollbar-color:auto}`,
  `html::-webkit-scrollbar{display:none;width:0;height:0}`,
  `@media (forced-colors:active){html{scrollbar-width:auto}html::-webkit-scrollbar{display:block;width:auto;height:auto}}`
].join("\n");
var hideNativeCSS = (selector) => [
  `:is(${selector}){scrollbar-width:none;-ms-overflow-style:none}`,
  `:is(${selector})::-webkit-scrollbar{display:none;width:0;height:0}`
].join("\n");
var nativeThemeCSS = (exclude) => {
  const trimmed = exclude.trim();
  const sel = `:where(*:not(html)${trimmed ? `:not(:is(${exclude}))` : ""})`;
  return [
    `${sel}{scrollbar-width:thin;scrollbar-color:var(--_gs-thumb-bg) var(--_gs-track-bg)}`,
    // Leaving an element out of the themed selector is not enough: both properties are
    // inherited, so an excluded element would still pick the theme up from its ancestors.
    // Reset it explicitly, and its own descendants with it.
    ...trimmed ? [`:where(:is(${exclude}), :is(${exclude}) *){scrollbar-width:auto;scrollbar-color:auto}`] : [],
    `${sel}::-webkit-scrollbar{width:var(--gs-native-gutter);height:var(--gs-native-gutter);background:transparent}`,
    `${sel}::-webkit-scrollbar-track{background:var(--_gs-track-bg)}`,
    `${sel}::-webkit-scrollbar-corner{background:transparent}`,
    `${sel}::-webkit-scrollbar-thumb{background-color:var(--_gs-thumb-bg);border:2px solid transparent;border-radius:var(--gs-thumb-radius);background-clip:padding-box;box-shadow:var(--_gs-thumb-shadow);-webkit-backdrop-filter:blur(var(--gs-thumb-blur));backdrop-filter:blur(var(--gs-thumb-blur))}`,
    `${sel}::-webkit-scrollbar-thumb:hover{background-color:var(--_gs-thumb-bg-hover)}`,
    `${sel}::-webkit-scrollbar-thumb:active{background-color:var(--_gs-thumb-bg-active)}`
  ].join("\n");
};
var buildCSS = (options = {}) => {
  const {
    scope = "all",
    exclude = DEFAULT_EXCLUDE,
    hideNative = DEFAULT_HIDE_NATIVE,
    colorScheme = "auto",
    darkSelector = DEFAULT_DARK_SELECTOR,
    lightSelector = DEFAULT_LIGHT_SELECTOR,
    preset = "glass",
    theme = {},
    hideDocument = true,
    themeScope = ""
  } = options;
  const resolved = resolveTheme(preset, theme);
  const vars = serialise(themeToVars(resolved));
  const parts = [];
  parts.push(`:root{${vars};${mapping(false)}}`);
  parts.push(`${R}{${mapping(false)}}`);
  const tokenScope = themeScope.trim();
  const scoped = tokenScope ? `,:is(${tokenScope})` : "";
  if (tokenScope) parts.push(`:is(${tokenScope}){${vars};${mapping(false)}}`);
  if (colorScheme === "dark") {
    parts.push(`:root,${R}${scoped}{${mapping(true)}}`);
  } else if (colorScheme === "auto") {
    parts.push(`@media (prefers-color-scheme:dark){:root,${R}${scoped}{${mapping(true)}}}`);
    if (darkSelector.trim()) parts.push(`:is(${darkSelector}),:is(${darkSelector}) ${R}{${mapping(true)}}`);
    if (lightSelector.trim())
      parts.push(`:is(${lightSelector}),:is(${lightSelector}) ${R}{${mapping(false)}}`);
  }
  parts.push(overlayCSS());
  if (hideDocument) parts.push(documentHideCSS());
  if (scope === "all") parts.push(nativeThemeCSS(exclude));
  if (hideNative.trim()) parts.push(hideNativeCSS(hideNative));
  return parts.join("\n");
};
var glassScrollCSS = buildCSS();
export {
  CLASS,
  DEFAULT_DARK_SELECTOR,
  DEFAULT_EXCLUDE,
  DEFAULT_HIDE_NATIVE,
  DEFAULT_LIGHT_SELECTOR,
  buildCSS,
  clamp,
  computeAxis,
  createGlassScroll,
  defineTheme,
  dragToScroll,
  glassScrollCSS,
  presets,
  resolveTheme,
  themeToVars,
  thumbOffset,
  thumbSize
};
