/* ==========================================================================
   StepBridge project page — interactions
   Vanilla JS, no build step.
   ========================================================================== */
(function () {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ------------------------------ theme ------------------------------ */
  const root = document.documentElement;
  const themeBtn = $("#themeToggle");
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  function applyTheme(theme) {
    if (theme !== "light" && theme !== "dark") theme = "dark";
    root.dataset.theme = theme;
    if (themeMeta) themeMeta.setAttribute("content", theme === "dark" ? "#0a0f1c" : "#faf8f4");
    if (themeBtn) {
      themeBtn.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
      themeBtn.setAttribute("title", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
    }
    try { localStorage.setItem("sb-theme", theme); } catch (e) {}
  }

  // Allow ?theme=dark|light for sharing / screenshots.
  const urlTheme = new URLSearchParams(window.location.search).get("theme");
  if (urlTheme === "dark" || urlTheme === "light") applyTheme(urlTheme);

  themeBtn?.addEventListener("click", () => {
    applyTheme(root.dataset.theme === "dark" ? "light" : "dark");
  });

  /* ------------------------------ header ----------------------------- */
  const header = $("#header");
  const toTop = $("#toTop");

  function onScroll() {
    const y = window.scrollY;
    header?.classList.toggle("is-scrolled", y > 12);
    if (toTop) {
      const show = y > 900;
      toTop.style.opacity = show ? "1" : "0";
      toTop.style.pointerEvents = show ? "auto" : "none";
      toTop.style.transform = show ? "none" : "translateY(8px)";
    }
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  toTop?.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  });

  /* --------------------------- mobile nav ---------------------------- */
  const navToggle = $("#navToggle");
  const navDrawer = $("#navDrawer");

  function closeDrawer() {
    navDrawer?.classList.remove("is-open");
    navToggle?.setAttribute("aria-expanded", "false");
  }

  navToggle?.addEventListener("click", () => {
    const open = navDrawer?.classList.toggle("is-open");
    navToggle.setAttribute("aria-expanded", open ? "true" : "false");
  });

  $$("a", navDrawer).forEach((a) => a.addEventListener("click", closeDrawer));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDrawer();
  });

  /* --------------------------- active nav ---------------------------- */
  const navLinks = $$(".nav__links a");
  const sectionIds = ["videos", "method", "abstract", "results", "analysis", "citation"];
  const sectionEls = sectionIds.map((id) => document.getElementById(id)).filter(Boolean);

  if ("IntersectionObserver" in window && sectionEls.length) {
    const navObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const id = entry.target.id;
          navLinks.forEach((link) => {
            link.classList.toggle("is-active", link.getAttribute("href") === "#" + id);
          });
        });
      },
      { rootMargin: "-45% 0px -50% 0px", threshold: 0 }
    );
    sectionEls.forEach((el) => navObserver.observe(el));
  }

  /* ----------------------------- reveal ------------------------------ */
  const revealEls = $$(".reveal");
  if (!reduceMotion && "IntersectionObserver" in window) {
    const revealObserver = new IntersectionObserver(
      (entries, obs) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-in");
          obs.unobserve(entry.target);
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
    );

    revealEls.forEach((el) => {
      const group = el.parentElement;
      if (group) {
        const siblings = $$(":scope > .reveal", group);
        if (siblings.length > 1) {
          el.style.transitionDelay = Math.min(siblings.indexOf(el), 5) * 70 + "ms";
        }
      }
      revealObserver.observe(el);
    });
  } else {
    revealEls.forEach((el) => el.classList.add("is-in"));
  }

  /* -------------------------- table filter --------------------------- */
  const table = $("#mainTable");
  if (table) {
    const rows = $$("tbody tr", table);
    const chips = $$(".chip[data-filter]");

    chips.forEach((chip) => {
      chip.addEventListener("click", () => {
        chips.forEach((c) => c.classList.remove("is-active"));
        chip.classList.add("is-active");
        const filter = chip.dataset.filter;
        rows.forEach((row) => {
          const show = filter === "all" || row.dataset.group === filter;
          row.classList.toggle("hide", !show);
        });
      });
    });
  }

  /* --------------------- benchmark table tabs ------------------------ */
  const tableTabs = $$(".table-tab");
  const tablePanels = $$(".table-panel");
  if (tableTabs.length) {
    const chipRow = $('[data-chips="core"]');
    tableTabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        const key = tab.dataset.table;
        tableTabs.forEach((t) => {
          const on = t === tab;
          t.classList.toggle("is-active", on);
          t.setAttribute("aria-selected", on ? "true" : "false");
        });
        tablePanels.forEach((p) => p.classList.toggle("is-active", p.dataset.panel === key));
        if (chipRow) chipRow.hidden = key !== "core";
      });
    });
  }

  /* ------------------------ image lightbox --------------------------- */
  const dialog = $("#lightbox");  const lbTitle = $("#lbTitle");
  const lbSub = $("#lbSub");
  const lbMedia = $("#lbMedia");
  const lbCaption = $("#lbCaption");
  let lastFocus = null;

  /* ------------------------------------------------------------------ */
  /* FLIP zoom between a thumbnail and a dialog's picture                 */
  /*                                                                     */
  /* The reader clicks a small frame and the picture grows out of exactly */
  /* that spot; closing reverses it, so the picture is put back rather    */
  /* than switched off.                                                   */
  /* ------------------------------------------------------------------ */

  const ZOOM_MS = 460;
  const EASE_ZOOM = "cubic-bezier(0.16, 1, 0.3, 1)";
  const prefersStill = () =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** The rect an element occupies, or null if it is gone or invisible. */
  function rectOf(node) {
    if (!node || !node.isConnected) return null;
    const r = node.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }

  /**
   * Build a fixed-position layer holding `src` and morph it between two rects.
   * The layer is `overflow: hidden` with a cover background, so the picture
   * fills whatever box it currently occupies and reveals more of itself as it
   * grows -- which is what makes the thumbnail-to-full-frame change look
   * continuous rather than like a stretch.
   */
  function ghostBetween(src, from, to) {
    const g = document.createElement("div");
    g.className = "zoomghost";
    g.style.left = from.left + "px";
    g.style.top = from.top + "px";
    g.style.width = from.width + "px";
    g.style.height = from.height + "px";
    /* Top-left origin makes the mapping exact: scaling about the top-left keeps
       that corner fixed, so translating by the difference of the two top-lefts
       lands the ghost precisely on the target box. With the default centre
       origin the scale moved the box as well and the result drifted. */
    g.style.transformOrigin = "top left";
    if (src) g.style.backgroundImage = `url("${src}")`;
    document.body.appendChild(g);

    const dx = to.left - from.left;
    const dy = to.top - from.top;
    const sx = to.width / from.width;
    const sy = to.height / from.height;

    const anim = g.animate(
      [
        { transform: "translate3d(0,0,0) scale(1,1)" },
        { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})` },
      ],
      { duration: ZOOM_MS, easing: EASE_ZOOM, fill: "both" }
    );

    return anim.finished
      .catch(() => {})
      .then(() => {
        g.remove();
      });
  }

  /**
   * Open a dialog and grow the picture into it.
   *
   * `source` is the element that was clicked; `mediaOf` returns the element the
   * picture should end up filling (the player stage or the wipe stage). The
   * dialog's chrome is hidden until the morph lands, so the reader never sees
   * it snap into place.
   */
  async function openWithZoom(dialogEl, source, posterSrc, mediaOf) {
    if (!dialogEl) return;
    lastFocus = document.activeElement;

    // measure the target before opening: once the dialog is modal, the layout
    // is final, so read it after showModal but before revealing anything
    const from = rectOf(source);

    document.body.classList.add("no-scroll");
    if (window.SBgallery) window.SBgallery.suspend();
    dialogEl.classList.add("is-morphing");
    if (typeof dialogEl.showModal === "function") {
      if (!dialogEl.open) dialogEl.showModal();
    } else {
      dialogEl.setAttribute("open", "");
    }
    dialogEl._zoomSourceEl = source && source.isConnected ? source : null;
    dialogEl._zoomSource = from;
    dialogEl._zoomPoster = posterSrc || null;

    const media = mediaOf ? mediaOf() : null;
    const to = rectOf(media);

    if (!from || !to || prefersStill()) {
      dialogEl.classList.remove("is-morphing");
      return;
    }

    await ghostBetween(posterSrc, from, to);
    dialogEl.classList.remove("is-morphing");
    const pending = dialogEl.querySelector(".is-pending-play");
    if (pending && pending._startPlayback) pending._startPlayback();
    // a quick settle so the handover is invisible
    if (media) {
      media.animate(
        [{ opacity: 0.6 }, { opacity: 1 }],
        { duration: 200, easing: "ease-out" }
      );
    }
  }

  /** Reverse: shrink the picture back to where it came from, then close. */
  async function closeWithZoom(dialogEl, mediaOf) {
    if (!dialogEl) return;

    const media = mediaOf ? mediaOf() : null;
    const from = rectOf(media);
    /* Prefer a live measurement of the element that was clicked: the deck
       rotates on its own, so a rect captured at open time can point at a place
       the card no longer occupies. Fall back to that rect for a frame that has
       since faded out (the pile cycles). */
    const to = rectOf(dialogEl._zoomSourceEl) || dialogEl._zoomSource;
    const poster = dialogEl._zoomPoster;

    if (!from || !to || prefersStill()) {
      if (typeof dialogEl.close === "function" && dialogEl.open) dialogEl.close();
      else dialogEl.removeAttribute("open");
      if (window.SBgallery) window.SBgallery.resume();
      return;
    }

    dialogEl.classList.add("is-morphing");
    await ghostBetween(poster, from, to);

    if (typeof dialogEl.close === "function" && dialogEl.open) dialogEl.close();
    else dialogEl.removeAttribute("open");
    dialogEl.classList.remove("is-morphing");
  }

  function openDialog() {
    if (!dialog) return;
    lastFocus = document.activeElement;
    document.body.classList.add("no-scroll");
    if (typeof dialog.showModal === "function") {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
    $("#lbClose")?.focus();
  }

  function finishClose() {
    document.body.classList.remove("no-scroll");
    if (window.SBgallery) window.SBgallery.resume();
    /* The close is asynchronous now (it plays a shrink first). If the reader
       opens another item while that is still running, this would wipe the
       *new* player -- so leave the dialog alone if something has reopened it. */
    if (dialog.open) return;
    dialog.classList.remove("is-fit");
    // stop and release any playing media
    $$("video", lbMedia).forEach((v) => {
      v.pause();
      v.removeAttribute("src");
      v.load();
    });
    lbMedia.innerHTML = "";
    lastFocus?.focus?.();
  }

  /* Closing reverses the growth: the picture is put back where it came from
     before the dialog is removed, so it reads as the frame returning rather
     than a panel switching off. */
  let closing = false;
  function closeDialog() {
    if (!dialog || closing) return;
    const player = lbMedia.querySelector(".vplay");
    if (!player || prefersStill()) {
      finishClose();
      return;
    }
    closing = true;
    closeWithZoom(dialog, () => player.querySelector(".vplay__stage")).then(() => {
      closing = false;
      finishClose();
    });
  }

  function openImage(src, title, sub, caption) {
    lbTitle.textContent = title || "Figure";
    lbSub.textContent = sub || "Click outside or press Esc to close";
    lbCaption.textContent = caption || "";
    lbMedia.innerHTML = "";
    const img = new Image();
    img.src = src;
    img.alt = title || "Paper figure";
    lbMedia.appendChild(img);
    openDialog();
  }

  /* ------------------------------------------------------------------ */
  /* video player                                                        */
  /*                                                                     */
  /* The native `controls` chrome is a light grey bar that ignores every  */
  /* colour on this page, and switching from a poster to a bare <video>   */
  /* leaves a black hole while the first frame decodes. This builds a     */
  /* small player instead: the poster is painted immediately, the video   */
  /* fades in only once it can play, and the controls are ours.           */
  /* ------------------------------------------------------------------ */

  /* ------------------------------------------------------------------ */
  /* hover preloader                                                      */
  /*                                                                     */
  /* Clicking a frame used to start with a cold fetch. Hovering it first  */
  /* costs nothing the reader notices and means the click has data to     */
  /* paint. Moving a warmed <video> into the player keeps its buffer, so   */
  /* the first frame is already decoded.                                  */
  /* ------------------------------------------------------------------ */

  const preload = (function () {
    const cache = new Map(); // src -> <video>
    const LIMIT = 4;
    const warmedAt = new Map();

    // Off-screen but still "visible" to the engine: `display: none` would let
    // the renderer deprioritise loading.
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText =
      "position:fixed;left:-9999px;top:0;width:2px;height:2px;overflow:hidden;opacity:0;pointer-events:none";
    document.addEventListener("DOMContentLoaded", () => document.body.appendChild(host));
    if (document.body) document.body.appendChild(host);

    function evict() {
      while (cache.size > LIMIT) {
        const [key, el] = cache.entries().next().value;
        cache.delete(key);
        try {
          el.pause();
          el.removeAttribute("src");
          el.load();
        } catch (e) {}
        el.remove();
      }
    }

    /** Start fetching `src` if it is not already here or warm. */
    function warm(src) {
      if (!src || cache.has(src)) return;
      // ignore rapid pointer sweeps: only a deliberate hover warms anything
      const now = Date.now();
      if (warmedAt.has(src) && now - warmedAt.get(src) < 30000) return;
      warmedAt.set(src, now);

      const v = document.createElement("video");
      v.muted = true;
      v.playsInline = true;
      v.preload = "auto";
      v.setAttribute("playsinline", "");
      v.setAttribute("aria-hidden", "true");
      v.src = src;
      host.appendChild(v);
      cache.set(src, v);
      try {
        v.load();
      } catch (e) {}
      evict();
    }

    /** Take the warmed element out of the cache, or null. */
    function take(src) {
      const v = src ? cache.get(src) : null;
      if (!v) return null;
      cache.delete(src);
      return v;
    }

    return { warm, take, cache };
  })();

  /** Called by the gallery on hover. */
  window.SBpreload = (src) => preload.warm(src);

  const fmtTime = (t) => {
    if (!isFinite(t) || t < 0) t = 0;
    const m = Math.floor(t / 60);
    const s2 = Math.floor(t % 60);
    return m + ":" + String(s2).padStart(2, "0");
  };

  function buildPlayer(src, poster, crop, legendRows, expectRatio) {
    const ICON = {
      play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5Z"/></svg>',
      pause:
        '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h3.2v14H7zM13.8 5H17v14h-3.2z"/></svg>',
      mute: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6.5 9H3v6h3.5L11 19V5Z"/><path d="m16 9 5 6M21 9l-5 6"/></svg>',
      sound:
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6.5 9H3v6h3.5L11 19V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12"/></svg>',
      full: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/></svg>',
    };

    const wrap = document.createElement("div");
    wrap.className = "vplay";
    wrap.tabIndex = 0;
    wrap.setAttribute("role", "region");
    wrap.setAttribute("aria-label", "Video player");

    const stage = document.createElement("div");
    stage.className = "vplay__stage";

    /* The poster sits directly on the stage: callers pass a file that is already
       the right shape, so trimming it again would flash a white edge while the
       morph runs. Only the video needs the crop wrapper, because the bands are
       burned into its pixels. */
    if (poster) {
      const img = document.createElement("img");
      img.className = "vplay__poster";
      img.src = poster;
      img.alt = "";
      img.setAttribute("aria-hidden", "true");
      stage.appendChild(img);
    }

    let cropInner = stage;
    if (crop) {
      cropInner = document.createElement("div");
      cropInner.className = "vplay__crop";
      /* Enlarge by 1/visible-fraction and pull the visible origin to the corner.
         The stage carries the *cropped* ratio, so the trimmed view fills the
         panel with no black edges. */
      const vw = crop.x1 - crop.x0;
      const vh = crop.y1 - crop.y0;
      cropInner.style.setProperty("--zx", String(1 / vw));
      cropInner.style.setProperty("--zy", String(1 / vh));
      cropInner.style.setProperty("--mx", String(crop.x0 / vw));
      cropInner.style.setProperty("--my", String(crop.y0 / vh));
      stage.appendChild(cropInner);
    }

    /* Reuse the warmed element if the reader hovered first: it already holds
       decoded data, and moving it keeps that. Otherwise build a fresh one. */
    const warmed = preload.take(src);
    const v = warmed || document.createElement("video");
    v.className = "vplay__video";
    if (!warmed) v.src = src;
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.preload = "auto";
    v.setAttribute("playsinline", "");
    v.style.cssText = "";
    cropInner.appendChild(v);

    /* The stage takes the clip's own aspect once it is known, so nothing is
       letterboxed and nothing is cropped. Until then the poster's ratio is used,
       which keeps the dialog from jumping when the video arrives. */
    const setAspect = (w, h) => {
      if (!w || !h) return;
      // a cropped clip is wider-to-narrower than its source: report the ratio of
      // what is actually visible, not of the file
      const rw = crop ? w * (crop.x1 - crop.x0) : w;
      const rh = crop ? h * (crop.y1 - crop.y0) : h;
      stage.style.setProperty("--ar", rw + " / " + rh);
      stage.style.setProperty("--arn", String(rw / rh));
      fitDialogTo(stage, rw / rh);
    };
    /* Seed the stage with the ratio the caller already knows.

       Without this, a cold clip left the stage on the CSS default (16 / 9) until
       metadata arrived: the stage became a tall box, the 3.47:1 video was
       letterboxed inside it, and the reader saw large black bands above and
       below the picture. A warmed clip hid the bug, which is why it only showed
       up sometimes. */
    if (expectRatio) {
      stage.style.setProperty("--ar", expectRatio);
      stage.style.setProperty("--arn", String(expectRatio));
      const [rw0, rh0] = String(expectRatio).split("/").map((n) => parseFloat(n));
      if (rw0 && rh0) fitDialogTo(stage, rw0 / rh0);
    }

    /* A warmed element may already have its metadata, in which case
       `loadedmetadata` has fired long ago and a late listener never runs -- the
       stage then kept the CSS default ratio and the clip played letterboxed
       inside it. Read the dimensions directly whenever they are already known. */
    const applyVideoAspect = () => setAspect(v.videoWidth, v.videoHeight);
    if (v.readyState >= 1 && v.videoWidth) applyVideoAspect();
    else v.addEventListener("loadedmetadata", applyVideoAspect, { once: true });
    v.addEventListener("resize", applyVideoAspect);
    if (poster) {
      const probe = new Image();
      probe.onload = () => {
        if (!v.videoWidth) setAspect(probe.naturalWidth, probe.naturalHeight);
      };
      probe.src = poster;
    }

    /* Row labels for a cropped grid. The clip still has the method names baked
       into its left band but that band is trimmed here, so the rows would be
       anonymous. The legend is a real column beside the stage -- not an overlay
       -- so the labels get full width ("StepBridge DMD2") and nothing of the
       picture is covered. It is built here and inserted next to the stage by the
       caller, below. */
    let legend = null;
    if (legendRows && legendRows.length) {
      legend = document.createElement("div");
      legend.className = "vplay__legend";
      legend.setAttribute("aria-hidden", "true");
      legendRows.forEach((label, i) => {
        const row = document.createElement("span");
        row.className = "vplay__legend-row";
        row.textContent = label;
        row.style.height = 100 / legendRows.length + "%";
        // the rows with a StepBridge prefix get a warm tint, matching zone 02's
        // "+ StepBridge" badge language
        if (/^StepBridge/.test(label)) row.classList.add("is-ours");
        legend.appendChild(row);
      });
    }

    const busy = document.createElement("div");
    busy.className = "vplay__busy";
    busy.innerHTML = '<i class="vplay__ring"></i>';
    stage.appendChild(busy);

    const big = document.createElement("button");
    big.className = "vplay__big";
    big.type = "button";
    big.setAttribute("aria-label", "Play");
    big.innerHTML = ICON.play;
    stage.appendChild(big);

    /* ---- control bar ---- */
    const bar = document.createElement("div");
    bar.className = "vplay__bar";

    const playBtn = document.createElement("button");
    playBtn.className = "vplay__btn";
    playBtn.type = "button";
    playBtn.setAttribute("aria-label", "Play");
    playBtn.innerHTML = ICON.play;

    const time = document.createElement("span");
    time.className = "vplay__time";
    time.textContent = "0:00";

    const track = document.createElement("div");
    track.className = "vplay__track";
    track.setAttribute("role", "slider");
    track.tabIndex = 0;
    track.setAttribute("aria-label", "Seek");
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", "100");
    track.setAttribute("aria-valuenow", "0");
    const buffered = document.createElement("i");
    buffered.className = "vplay__buffered";
    const played = document.createElement("i");
    played.className = "vplay__played";
    const knob = document.createElement("b");
    knob.className = "vplay__knob";
    track.append(buffered, played, knob);

    const muteBtn = document.createElement("button");
    muteBtn.className = "vplay__btn";
    muteBtn.type = "button";
    muteBtn.setAttribute("aria-label", "Unmute");
    muteBtn.innerHTML = ICON.mute;

    const fullBtn = document.createElement("button");
    fullBtn.className = "vplay__btn";
    fullBtn.type = "button";
    fullBtn.setAttribute("aria-label", "Full screen");
    fullBtn.innerHTML = ICON.full;

    bar.append(playBtn, time, track, muteBtn, fullBtn);

    /* stage + optional legend column, then the control bar underneath both */
    const row = document.createElement("div");
    row.className = "vplay__row";
    if (legend) row.appendChild(legend);
    row.appendChild(stage);
    wrap.append(row, bar);

    /* ---- behaviour ---- */
    const setPlayIcon = () => {
      const paused = v.paused;
      playBtn.innerHTML = paused ? ICON.play : ICON.pause;
      playBtn.setAttribute("aria-label", paused ? "Play" : "Pause");
      big.classList.toggle("is-hidden", !paused);
    };

    const toggle = () => {
      if (v.paused) v.play().catch(() => {});
      else v.pause();
    };

    playBtn.addEventListener("click", toggle);
    big.addEventListener("click", toggle);
    v.addEventListener("click", toggle);
    v.addEventListener("play", setPlayIcon);
    v.addEventListener("pause", setPlayIcon);

    v.addEventListener("waiting", () => wrap.classList.add("is-busy"));
    v.addEventListener("canplay", () => wrap.classList.remove("is-busy"));
    v.addEventListener("playing", () => {
      wrap.classList.remove("is-busy");
      // the cross-fade that hides the decode delay
      wrap.classList.add("is-live");
      setPlayIcon();
    });

    const paint = () => {
      const d = v.duration || 0;
      const p = d ? v.currentTime / d : 0;
      played.style.transform = "scaleX(" + p + ")";
      knob.style.left = p * 100 + "%";
      time.textContent = fmtTime(v.currentTime) + " / " + fmtTime(d);
      track.setAttribute("aria-valuenow", String(Math.round(p * 100)));
      try {
        if (v.buffered.length) {
          buffered.style.transform = "scaleX(" + v.buffered.end(v.buffered.length - 1) / d + ")";
        }
      } catch (e) {}
    };
    v.addEventListener("timeupdate", paint);
    v.addEventListener("durationchange", paint);

    let scrubbing = false;
    const seekTo = (e) => {
      const r = track.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      if (v.duration) v.currentTime = p * v.duration;
      paint();
    };
    track.addEventListener("pointerdown", (e) => {
      scrubbing = true;
      track.setPointerCapture(e.pointerId);
      seekTo(e);
    });
    track.addEventListener("pointermove", (e) => {
      if (scrubbing) seekTo(e);
    });
    const endScrub = (e) => {
      scrubbing = false;
      try {
        track.releasePointerCapture(e.pointerId);
      } catch (err) {}
    };
    track.addEventListener("pointerup", endScrub);
    track.addEventListener("pointercancel", endScrub);
    track.addEventListener("keydown", (e) => {
      if (!v.duration) return;
      if (e.key === "ArrowRight") v.currentTime = Math.min(v.duration, v.currentTime + 2);
      else if (e.key === "ArrowLeft") v.currentTime = Math.max(0, v.currentTime - 2);
      else return;
      e.preventDefault();
      paint();
    });

    muteBtn.addEventListener("click", () => {
      v.muted = !v.muted;
      muteBtn.innerHTML = v.muted ? ICON.mute : ICON.sound;
      muteBtn.setAttribute("aria-label", v.muted ? "Unmute" : "Mute");
    });

    fullBtn.addEventListener("click", () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (v.requestFullscreen) v.requestFullscreen();
      else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
    });

    wrap.addEventListener("keydown", (e) => {
      if (e.target !== wrap) return;
      if (e.key === " " || e.key === "k") {
        e.preventDefault();
        toggle();
      }
    });

    /* controls fade out while the pointer rests; any movement brings them back */
    let hideTimer = 0;
    const poke = () => {
      wrap.classList.add("is-awake");
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        if (!v.paused) wrap.classList.remove("is-awake");
      }, 3200);
    };
    wrap.addEventListener("pointermove", poke);
    wrap.addEventListener("pointerleave", poke);
    wrap.addEventListener("focusin", () => {
      clearTimeout(hideTimer);
      wrap.classList.add("is-awake");
    });
    poke();

    /* Play as soon as there is a frame to show. Only a clip that is still cold
       waits for the morph, because decoding during the ghost animation is what
       dropped frames before. Anything already buffered starts immediately --
       and a safety timer starts it anyway so a slow fetch can never leave the
       player sitting on the poster. */
    const startPlaying = () => {
      wrap.classList.remove("is-pending-play");
      v.play().catch(() => {});
    };
    wrap._startPlayback = startPlaying;
    if (v.readyState >= 2) {
      startPlaying();
    } else {
      wrap.classList.add("is-pending-play");
      v.addEventListener("canplay", startPlaying, { once: true });
      setTimeout(startPlaying, 900);
    }
    paint();

    return wrap;
  }

  /* The stage is capped by the viewport height, so its width follows from the
     aspect ratio. Setting that width here (instead of letting CSS guess) is what
     lets the dialog shrink-wrap it -- and that is what removes the black bars. */
  function fitDialogTo(stage, ratio) {
    const host = stage.closest("dialog");
    if (!host || !ratio) return;
    const zoom = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
    const vh = window.innerHeight / zoom;
    const maxStage = Math.min(vh * 0.62, 640);
    const maxWidth = (window.innerWidth / zoom) * 0.9;
    let h = maxStage;
    let w = h * ratio;
    if (w > maxWidth) {
      w = maxWidth;
      h = w / ratio;
    }
    stage.style.width = Math.round(w) + "px";
    stage.style.height = Math.round(h) + "px";
    stage.style.maxHeight = "none";
    host.classList.add("is-fit");
    /* Give the dialog the stage's width outright. `fit-content` is not enough:
       the caption paragraph is longer than the stage, so the dialog would grow
       to fit the text and leave dead black beside the picture. When a legend
       column is present its width is added, since it sits beside the stage. */
    const legend = host.querySelector(".vplay__legend");
    const extra = legend ? legend.offsetWidth : 0;
    host.style.width = Math.round(w) + extra + "px";
  }

  function openVideo(src, title, sub, caption, poster, crop, legendRows, source, expectRatio) {
    lbTitle.textContent = title || "Video";
    lbSub.textContent = sub || "";
    lbCaption.textContent =
      caption || "Left: baseline two-step student. Right: the same student with StepBridge.";
    lbMedia.innerHTML = "";
    const player = buildPlayer(src, poster, crop, legendRows, expectRatio);
    lbMedia.appendChild(player);
    const mediaOf = () => player.querySelector(".vplay__stage");
    openWithZoom(dialog, source, poster, mediaOf);
  }

  $("#lbClose")?.addEventListener("click", closeDialog);
  dialog?.addEventListener("click", (e) => {
    if (e.target === dialog) closeDialog();
  });
  dialog?.addEventListener("cancel", (e) => {
    e.preventDefault();
    closeDialog();
  });
  dialog?.addEventListener("close", () => {
    document.body.classList.remove("no-scroll");
    $$("video", lbMedia).forEach((v) => {
      v.pause();
      v.removeAttribute("src");
      v.load();
    });
    lbMedia.innerHTML = "";
    lbMedia.innerHTML = "";
  });

  /* zoomable figures */
  $$("[data-zoom]").forEach((el) => {
    el.setAttribute("role", "button");
    el.setAttribute("tabindex", "0");
    const caption = el.dataset.caption || "";
    const title = el.closest("figure")?.querySelector("figcaption b")?.textContent || "Figure";
    const open = () => openImage(el.dataset.zoom, title, "Paper figure", caption);
    el.addEventListener("click", open);
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open();
      }
    });
  });

  /* expose the video lightbox for the cinema carousel */
  window.SBopenVideo = openVideo;
  // the gallery's wipe dialog reuses the same morph, so both regions move alike
  window.SBzoom = { open: openWithZoom, close: closeWithZoom, still: prefersStill };

  /* ------------------ abstract ⇄ flowchart cross-links --------------- */
  const refMarks = $$(".ref-mark");
  if (refMarks.length) {
    const stages = $$(".flow__stage[data-stage]");
    const lit = (ref, on) => {
      stages.forEach((s) => {
        if (s.dataset.stage === ref) s.classList.toggle("is-lit", on);
      });
      refMarks.forEach((m) => {
        if (m.dataset.ref === ref) m.classList.toggle("is-active", on);
      });
    };
    refMarks.forEach((mark) => {
      const ref = mark.dataset.ref;
      mark.setAttribute("role", "button");
      mark.setAttribute("tabindex", "0");
      mark.addEventListener("mouseenter", () => lit(ref, true));
      mark.addEventListener("mouseleave", () => lit(ref, false));
      mark.addEventListener("focus", () => lit(ref, true));
      mark.addEventListener("blur", () => lit(ref, false));
      const jump = () => {
        const target = stages.find((s) => s.dataset.stage === ref);
        if (!target) return;
        const chart = $(".flowchart");
        // On stacked layouts the chart can be far below; bring it into view.
        if (chart && chart.getBoundingClientRect().top > window.innerHeight * 0.9) {
          chart.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
        }
        lit(ref, true);
        setTimeout(() => lit(ref, false), 1600);
      };
      mark.addEventListener("click", jump);
      mark.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          jump();
        }
      });
    });
  }

  /* ----------------------------- copy bib ---------------------------- */
  const copyBtn = $("#copyBib");
  const toast = $("#toast");
  const toastText = $("#toastText");
  let toastTimer = null;

  function showToast(message) {
    if (!toast) return;
    toastText.textContent = message;
    toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 2200);
  }

  copyBtn?.addEventListener("click", async () => {
    const text = $("#bibtex")?.innerText?.trim() || "";
    try {
      await navigator.clipboard.writeText(text);
    } catch (err) {
      // Fallback for file:// or restricted contexts.
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); } catch (e) {}
      document.body.removeChild(ta);
    }
    const label = copyBtn.querySelector("span");
    if (label) {
      label.textContent = "Copied";
      setTimeout(() => (label.textContent = "Copy"), 1800);
    }
    showToast("BibTeX copied to clipboard");
  });

})();
