/* ==========================================================================
   Video gallery — three regions, one file.

   01  `.vgrid`  a 3 x 3 carousel. Nine matched pairs on screen at once; the
       set advances on a timer, on the arrows, or on a dot. Only the visible
       set ever gets a `src`, so navigating the page costs one set of bytes.
   02  `.wipe`   a draggable wipe. The clip's left half is the four-step model
       and its right half is ours at two steps; because both layers come from
       one file they stay on the same frame, which is the only way the quality
       difference is readable.
   03  `.vdeck`  a fanned hand. The first prompt is the cover and sits on top;
       the rest fan out behind it. Hovering draws one, clicking opens it large.

   Everything degrades to posters when `prefers-reduced-motion` is set.
   ========================================================================== */
(function () {
  "use strict";

  const root = document.querySelector(".vgal");
  const dataEl = document.getElementById("videoManifest");
  if (!root || !dataEl) return;

  const DATA = JSON.parse(dataEl.textContent);
  const VID = "assets/videos/";
  const POS = "assets/posters/";
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const DWELL = 7600;
  const SLOTS = 9;

  const el = (tag, cls, html) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  };

  const ICON = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>',
    pause:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 5v14M15 5v14"/></svg>',
    prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5-7 7 7 7"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg>',
    expand:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/></svg>',
  };

  const CAPTION_PAIR =
    "Left: the base student at its own step count. Right: the same student after StepBridge, at two steps.";
  const CAPTION_SEED =
    "Rows top to bottom: SMD, DMD, DMD2, rCM, AnyFlow, StepBridge-SMD, StepBridge-DMD, StepBridge-DMD2. Columns are five seeds.";

  function openLightbox(src, title, sub, caption) {
    if (typeof window.SBopenVideo === "function") {
      window.SBopenVideo(src, title, sub, caption);
    }
  }

  /* ====================================================================== */
  /* 01 · 3 x 3 carousel                                                     */
  /* ====================================================================== */

  (function grid() {
    const wall = document.getElementById("gridWall");
    if (!wall) return;

    const pageEl = document.getElementById("gridPage");
    const dots = document.getElementById("gridDots");
    const progress = document.getElementById("gridProgress");
    const chips = document.getElementById("gridChips");
    const playBtn = document.getElementById("gridPlay");
    const prevBtn = document.getElementById("gridPrev");
    const nextBtn = document.getElementById("gridNext");
    const hint = document.getElementById("gridHint");

    const state = {
      list: DATA.two,
      group: "all",
      set: 0,
      playing: true,
      visible: false,
      elapsed: 0,
      last: 0,
      raf: 0,
      tiles: [],
      pinned: -1, // slot frozen under the pointer
    };

    // Backbone only. Six method filters asked the reader to hold a taxonomy in
    // their head before they had looked at a single clip.
    const GROUPS = [
      ["all", "All", () => DATA.two],
      ["1.3B", "1.3B", () => DATA.two.filter((x) => x.m === "1.3B")],
      ["14B", "14B", () => DATA.two.filter((x) => x.m === "14B")],
    ];

    const setCount = () => Math.max(1, Math.ceil(state.list.length / SLOTS));
    // Always nine. The last set wraps around rather than emptying out: a full
    // 3 x 3 block reads as a wall, a half-empty one reads as a bug. Each tile
    // still shows its own prompt title, so a repeat is visible as a repeat.
    const itemAt = (set, slot) => {
      const n = state.list.length;
      if (!n) return null;
      return state.list[(set * SLOTS + slot) % n];
    };

    /* ---- build the nine tiles once ---- */
    for (let i = 0; i < SLOTS; i++) {
      const fig = el("figure", "vtile");
      fig.innerHTML =
        '<div class="vtile__frame">' +
        '<img class="vtile__poster" alt="" aria-hidden="true" loading="lazy" decoding="async">' +
        '<video class="vtile__video" muted loop playsinline preload="none" ' +
        'aria-label="Matched comparison, the original student on the left and StepBridge on the right"></video>' +
        '<span class="vtile__seam" aria-hidden="true"></span>' +
        '<span class="vtile__tag vtile__tag--l"></span>' +
        '<span class="vtile__tag vtile__tag--r"></span>' +
        '<button class="vtile__expand" type="button" aria-label="Open this comparison full size">' +
        ICON.expand +
        "</button></div>" +
        '<figcaption class="vtile__cap">' +
        '<span class="vtile__title"></span>' +
        '<span class="vtile__tags"></span></figcaption>';

      const tile = {
        fig,
        frame: fig.querySelector(".vtile__frame"),
        poster: fig.querySelector(".vtile__poster"),
        video: fig.querySelector(".vtile__video"),
        tagL: fig.querySelector(".vtile__tag--l"),
        tagR: fig.querySelector(".vtile__tag--r"),
        title: fig.querySelector(".vtile__title"),
        tags: fig.querySelector(".vtile__tags"),
        item: null,
        src: "",
      };

      const open = () => {
        if (!tile.item) return;
        openLightbox(
          VID + tile.item.v,
          tile.item.t,
          tile.item.m + " \u00b7 two-step",
          CAPTION_PAIR
        );
      };
      fig.querySelector(".vtile__expand").addEventListener("click", (e) => {
        e.stopPropagation();
        open();
      });
      tile.video.addEventListener("click", open);
      tile.video.addEventListener("playing", () => tile.frame.classList.add("is-live"));
      tile.video.addEventListener("emptied", () => tile.frame.classList.remove("is-live"));

      /* Pinning: the tile under the pointer keeps the clip it is showing while
         the other eight move on. Freezing the whole row would stall the page;
         freezing the whole tile (including its video) would hide the motion the
         comparison is about -- so only the *rotation* is held. */
      const pin = () => {
        if (state.pinned === i) return;
        state.pinned = i;
        fig.classList.add("is-pinned");
      };
      const unpin = () => {
        if (state.pinned !== i) return;
        state.pinned = -1;
        fig.classList.remove("is-pinned");
        // rejoin the current set immediately instead of waiting for the timer
        const back = itemAt(state.set, i);
        if (back && tile.item !== back) paintTile(tile, back);
      };
      fig.addEventListener("pointerenter", pin);
      fig.addEventListener("pointerleave", unpin);
      fig.addEventListener("focusin", pin);
      fig.addEventListener("focusout", (e) => {
        if (!fig.contains(e.relatedTarget)) unpin();
      });

      wall.appendChild(fig);
      state.tiles.push(tile);
    }

    function paintTile(tile, item) {
      tile.item = item;
      tile.poster.src = POS + item.p;
      tile.title.textContent = item.t;
      tile.tags.innerHTML = "<i>" + item.m + "</i><i>" + item.k + "</i>";
      tile.tagL.textContent = "2-STEP";
      tile.tagR.textContent = "+ STEPBRIDGE";

      const want = VID + item.v;
      if (tile.src !== want) {
        tile.src = want;
        tile.video.src = want;
      }
      // The poster stays visible until the video has produced a frame. Marking
      // the tile live up-front left a black rectangle whenever autoplay was
      // slow or refused, which is exactly what a visitor sees first.
      if (state.playing && state.visible) {
        tile.video.play().catch(() => {
          tile.frame.classList.remove("is-live");
        });
      } else {
        tile.video.pause();
        tile.frame.classList.remove("is-live");
      }
    }

    function paintSet() {
      const n = state.list.length;
      const empty = !n;
      state.tiles.forEach((t, slot) => {
        const item = empty ? null : itemAt(state.set, slot);
        t.fig.hidden = !item;
        if (!item) {
          t.video.pause();
          return;
        }
        if (slot === state.pinned && t.item) return; // held under the pointer
        paintTile(t, item);
      });
      if (pageEl) {
        pageEl.textContent =
          "set " + String(state.set + 1).padStart(2, "0") + " / " + String(setCount()).padStart(2, "0");
      }
      renderDots();
      state.elapsed = 0;
      if (progress) progress.style.transform = "scaleX(0)";
    }

    function renderDots() {
      if (!dots) return;
      const n = setCount();
      if (dots.children.length !== n) {
        dots.innerHTML = "";
        for (let i = 0; i < n; i++) {
          const b = el("button", "vdot");
          b.type = "button";
          b.setAttribute("aria-label", "Show comparison set " + (i + 1));
          b.addEventListener("click", () => goTo(i));
          dots.appendChild(b);
        }
      }
      Array.from(dots.children).forEach((d, i) => d.classList.toggle("is-active", i === state.set));
    }

    function pauseAll() {
      state.tiles.forEach((t) => t.video.pause());
    }

    function resumeAll() {
      if (!state.playing || !state.visible) return;
      state.tiles.forEach((t) => {
        if (t.src && !t.fig.hidden) t.video.play().catch(() => {});
      });
    }

    function goTo(i) {
      const n = setCount();
      state.set = ((i % n) + n) % n;
      pauseAll();
      paintSet();
      resumeAll();
    }

    function setPlaying(on) {
      state.playing = on;
      root.classList.toggle("is-paused", !on);
      if (playBtn) {
        playBtn.setAttribute("aria-label", on ? "Pause playback" : "Start playback");
        playBtn.setAttribute("title", on ? "Pause playback" : "Start playback");
      }
      if (on) resumeAll();
      else pauseAll();
    }

    /* ---- chips ---- */
    if (chips) {
      GROUPS.forEach(([key, label, pick]) => {
        const b = el("button", "chip");
        b.type = "button";
        b.dataset.group = key;
        b.textContent = label;
        const list = pick();
        b.title = list.length + " clips";
        b.classList.toggle("is-active", key === "init");
        b.addEventListener("click", () => {
          Array.from(chips.children).forEach((c) => c.classList.toggle("is-active", c === b));
          state.group = key;
          state.list = list.length ? list : DATA.two;
          state.set = 0;
          pauseAll();
          paintSet();
          resumeAll();
        });
        chips.appendChild(b);
      });
    }

    playBtn && playBtn.addEventListener("click", () => setPlaying(!state.playing));
    prevBtn && prevBtn.addEventListener("click", () => goTo(state.set - 1));
    nextBtn && nextBtn.addEventListener("click", () => goTo(state.set + 1));

    root.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      if (!wall.contains(document.activeElement) && document.activeElement !== root) return;
      e.preventDefault();
      goTo(state.set + (e.key === "ArrowRight" ? 1 : -1));
    });

    function loop(now) {
      const dt = state.last ? Math.min(0.05, (now - state.last) / 1000) : 0.016;
      state.last = now;
      const stalled = !state.playing || !state.visible || reduceMotion;
      if (!stalled) {
        state.elapsed += dt * 1000;
        if (state.elapsed >= DWELL) goTo(state.set + 1);
      }
      if (progress) progress.style.transform = "scaleX(" + Math.min(1, state.elapsed / DWELL) + ")";
      state.raf = requestAnimationFrame(loop);
    }

    function start() {
      if (state.raf) return;
      state.last = 0;
      state.raf = requestAnimationFrame(loop);
    }

    function stop() {
      if (state.raf) cancelAnimationFrame(state.raf);
      state.raf = 0;
    }

    if ("IntersectionObserver" in window) {
      new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            state.visible = entry.isIntersecting;
            if (entry.isIntersecting) {
              state.elapsed = 0;
              resumeAll();
              start();
            } else {
              pauseAll();
              stop();
            }
          });
        },
        { threshold: 0.08 }
      ).observe(wall);
    } else {
      state.visible = true;
      start();
    }

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        pauseAll();
        stop();
      } else if (state.visible) {
        resumeAll();
        start();
      }
    });

    if (reduceMotion) {
      state.playing = false;
      root.classList.add("is-paused");
      if (hint) hint.textContent = "Reduced motion \u00b7 auto-advance off, stills only";
      state.tiles.forEach((t) => t.video.removeAttribute("src"));
    }

    paintSet();
  })();

  /* ====================================================================== */
  /* 02 · photo wall + wipe dialog                                          */
  /*                                                                        */
  /* The wall is for browsing: every comparison visible at once, no controls. */
  /* A wipe needs one clip at full size to be useful, so it lives in a        */
  /* dialog that a wall frame opens. Same trick either way: both halves come   */
  /* from one file, so they can never drift out of sync.                      */
  /* ====================================================================== */

  (function wall() {
    const grid = document.getElementById("wallGrid");
    const dlg = document.getElementById("wipeDialog");
    if (!grid) return;

    /* ---------- the wall ---------- */
    DATA.four.forEach((item) => {
      const card = el("button", "wframe");
      card.type = "button";
      card.title = item.t;
      card.innerHTML =
        '<img src="' + POS + item.p + '" alt="" loading="lazy" decoding="async">' +
        '<span class="wframe__tag wframe__tag--l">4-step</span>' +
        '<span class="wframe__tag wframe__tag--r">2-step</span>' +
        '<span class="wframe__cap">' + item.t + "</span>" +
        '<span class="wframe__zoom"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/></svg></span>';
      card.addEventListener("click", () => openWipe(item));
      grid.appendChild(card);
    });

    /* ---------- the wipe ---------- */
    if (!dlg) return;

    const stage = document.getElementById("wipeStage");
    const vidA = stage.querySelector(".wipe__layer--a video");
    const vidB = stage.querySelector(".wipe__layer--b video");
    const layerB = document.getElementById("wipeLayerB");
    const handle = document.getElementById("wipeHandle");
    const flipBtn = document.getElementById("wipeFlip");
    const titleEl = document.getElementById("wipeTitle");
    const subEl = document.getElementById("wipeSub");
    const strip = document.getElementById("wipeStrip");

    const state = { index: 0, pos: 50, drag: false };

    function familyOf(item) {
      return DATA.four.filter((x) => x.k === item.k && x.m === item.m);
    }

    function setPos(p) {
      state.pos = Math.max(1, Math.min(99, p));
      layerB.style.clipPath = "inset(0 0 0 " + state.pos + "%)";
      handle.style.left = state.pos + "%";
      stage.setAttribute("aria-valuenow", String(Math.round(state.pos)));
    }

    function load(list, i) {
      const item = list[i % list.length];
      state.list = list;
      state.index = i % list.length;

      const src = VID + item.v;
      [vidA, vidB].forEach((v) => {
        if (v.getAttribute("src") !== src) v.src = src;
      });
      const go = () => {
        vidA.play().catch(() => {});
        vidB.play().catch(() => {});
      };
      go();
      vidA.addEventListener("loadeddata", go, { once: true });

      titleEl.textContent = item.t;
      subEl.textContent = item.m + " \u00b7 " + item.k + " \u00b7 4-step reference vs. 2-step StepBridge";

      Array.from(strip.children).forEach((c, k) => c.classList.toggle("is-active", k === state.index));
    }

    function openWipe(item) {
      const list = familyOf(item);
      const idx = Math.max(0, list.findIndex((x) => x.v === item.v));

      strip.innerHTML = "";
      list.forEach((it, k) => {
        const b = el("button", "wthumb");
        b.type = "button";
        b.title = it.t;
        b.innerHTML = '<img src="' + POS + it.p + '" alt="" decoding="async">';
        b.addEventListener("click", () => load(list, k));
        strip.appendChild(b);
      });

      setPos(50);
      load(list, idx);

      if (modal(dlg)) dlg.showModal();
      else dlg.setAttribute("open", "");
      document.body.classList.add("no-scroll");
      stage.focus({ preventScroll: true });
    }

    function closeWipe() {
      vidA.pause();
      vidB.pause();
      dlg.close();
      document.body.classList.remove("no-scroll");
    }

    function modal(node) {
      return typeof node.showModal === "function";
    }

    document.getElementById("wipeClose").addEventListener("click", closeWipe);
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) closeWipe();
    });
    dlg.addEventListener("cancel", (e) => {
      e.preventDefault();
      closeWipe();
    });

    /* keep the two halves on the same frame, or the comparison lies */
    vidA.addEventListener("timeupdate", () => {
      if (!vidB.currentSrc) return;
      if (Math.abs(vidA.currentTime - vidB.currentTime) > 0.06) {
        vidB.currentTime = vidA.currentTime;
      }
    });

    /* drag to wipe */
    const posFromEvent = (e) => {
      const r = stage.getBoundingClientRect();
      return ((e.clientX - r.left) / r.width) * 100;
    };

    stage.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".wipe__flip")) return;
      state.drag = true;
      stage.setPointerCapture(e.pointerId);
      setPos(posFromEvent(e));
      e.preventDefault();
    });
    stage.addEventListener("pointermove", (e) => {
      if (state.drag) setPos(posFromEvent(e));
    });
    const stopDrag = (e) => {
      state.drag = false;
      try {
        stage.releasePointerCapture(e.pointerId);
      } catch (_) {}
    };
    stage.addEventListener("pointerup", stopDrag);
    stage.addEventListener("pointercancel", stopDrag);

    stage.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      setPos(state.pos + (e.key === "ArrowRight" ? 4 : -4));
    });

    flipBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setPos(state.pos > 50 ? 3 : 97);
    });
  })();

  /* ====================================================================== */
  /* 03 · fanned deck                                                        */
  /* ====================================================================== */

  (function deck() {
    const host = document.getElementById("deckHand");
    if (!host) return;

    const cards = [];
    let active = -1;

    DATA.seed.forEach((item, i) => {
      const wrap = el("figure", "vdeck__card");
      wrap.innerHTML =
        '<span class="vdeck__num">' + String(i + 1).padStart(2, "0") + "</span>" +
        '<div class="vcard">' +
        '<img class="vcard__poster" alt="" loading="lazy" decoding="async" src="' + POS + item.p + '">' +
        '<button class="vcard__play" type="button" aria-label="Play the seed grid"><i>' + ICON.play + "</i></button>" +
        '<figcaption class="vcard__cap">' + item.t + "</figcaption>" +
        "</div>";

      const open = () =>
        openLightbox(VID + item.v, item.t, "8 methods \u00d7 5 seeds", CAPTION_SEED);

      wrap.querySelector(".vcard__play").addEventListener("click", (e) => {
        e.stopPropagation();
        open();
      });
      wrap.querySelector(".vcard").addEventListener("click", open);
      wrap.addEventListener("pointerenter", () => setActive(i));
      wrap.addEventListener("focusin", () => setActive(i));

      host.appendChild(wrap);
      cards.push(wrap);
    });

    host.addEventListener("pointerleave", () => setActive(-1));
    host.addEventListener("focusout", (e) => {
      if (!host.contains(e.relatedTarget)) setActive(-1);
    });

    function layout() {
      const n = cards.length;
      if (!n) return;

      // The first card is the cover: fully visible, highest z, least rotation.
      // Everything after it fans to the right and drops behind, so the stack
      // reads as "this one first, then the rest of the hand".
      const cw = cards[0].offsetWidth || 190;
      const gap = cw * 0.2;
      const tilt = 5.4;
      const mid = (n - 1) / 2;

      cards.forEach((wrap, i) => {
        // centre the whole hand on the deck, then let index 0 sit leftmost and
        // on top: the first prompt is the cover, the rest fan out behind it
        let rot = i * tilt;
        let tx = (i - mid) * gap;
        let ty = i * 3.2;
        let sc = 1 - i * 0.012;
        let z = n - i;

        if (active >= 0) {
          if (i === active) {
            rot = 0;
            ty = -Math.max(26, cw * 0.14);
            sc = 1.4;
            z = 60;
          } else {
            // neighbours step aside so the drawn card is not covered
            const side = i < active ? -1 : 1;
            tx += side * gap * 0.42;
            ty += 5;
            sc = 0.97;
            z = n - i;
          }
        }

        wrap.style.setProperty("--rot", rot.toFixed(2) + "deg");
        wrap.style.setProperty("--tx", tx.toFixed(1) + "px");
        wrap.style.setProperty("--ty", ty.toFixed(1) + "px");
        wrap.style.setProperty("--sc", sc.toFixed(3));
        wrap.style.setProperty("--z", String(z));
        wrap.classList.toggle("is-front", active >= 0 ? i === active : i === 0);
        wrap.classList.toggle("is-dim", active >= 0 && i !== active);
      });
    }

    function setActive(i) {
      if (active === i) return;
      active = i;
      layout();
    }

    layout();
    window.addEventListener("resize", () => {
      clearTimeout(deck._t);
      deck._t = setTimeout(layout, 120);
    });
  })();
})();
