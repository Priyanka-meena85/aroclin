/**
 * aroclin - Smooth momentum scrolling for the home page (smooth-scroll.js)
 * Uses Lenis for eased mouse-wheel / trackpad scrolling on desktop.
 * Touch devices and visitors who prefer reduced motion keep native scrolling.
 */
(function () {
  "use strict";

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  if (reducedMotion || !finePointer || typeof window.Lenis !== "function") return;

  const lenis = new window.Lenis({
    duration: 1.15,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    wheelMultiplier: 1,
    // Let modals, overlays and inner scroll areas scroll natively.
    prevent: (node) => typeof node.matches === "function"
      && node.matches('[role="dialog"], .fixed, .overflow-y-auto, .overflow-auto, textarea, select, iframe')
  });

  function raf(time) {
    lenis.raf(time);
    requestAnimationFrame(raf);
  }
  requestAnimationFrame(raf);

  function headerOffset() {
    const header = document.getElementById("site-header");
    return header ? header.getBoundingClientRect().height + 8 : 0;
  }

  // In-page links (#services, #doctors, ...) glide to their section below the sticky header.
  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest && event.target.closest('a[href^="#"]');
    if (!link) return;
    const hash = link.getAttribute("href");
    if (!hash || hash === "#") return;
    let target;
    try { target = document.querySelector(hash); } catch (_) { return; }
    if (!target) return;
    event.preventDefault();
    lenis.scrollTo(target, { offset: -headerOffset() });
    if (history.pushState) history.pushState(null, "", hash);
    if (hash === "#main" && typeof target.focus === "function") target.focus({ preventScroll: true });
  });

  window.CareWellSmoothScroll = lenis;
})();
