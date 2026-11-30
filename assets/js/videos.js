/* ==========================================================================
   Video gallery — three regions, one file.

   01  `.vgrid`  a 3 x 3 carousel. Nine matched pairs on screen at once; the
       set advances on a timer, on the arrows, or on a dot. Only the visible
       set ever gets a `src`, so navigating the page costs one set of bytes.
   02  `.vwall`  a still wall for the four-step comparison. Posters only until
       a card is clicked, at which point that card plays in place — one at a
       time, never more.
   03  `.vdeck`  a fanned hand. Seven multi-seed grids overlap like held cards;
       hovering lifts one and spreads its neighbours, clicking opens it large.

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
      group: "init",
      set: 0,
      playing: true,
      hover: false,
      visible: false,
      elapsed: 0,
      last: 0,
      raf: 0,
      tiles: [],
    };

    const GROUPS = [
      ["init", "Initialization", () => DATA.two.filter((x) => x.i)],
      ["smd", "SMD", () => DATA.two.filter((x) => !x.i && x.k === "SMD")],
      ["dmd", "DMD", () => DATA.two.filter((x) => !x.i && x.k === "DMD")],
      ["dmd2", "DMD2", () => DATA.two.filter((x) => !x.i && x.k === "DMD2")],
      ["adv", "ADV", () => DATA.two.filter((x) => !x.i && x.k === "ADV")],
      ["rcm", "rCM", () => DATA.two.filter((x) => !x.i && x.k === "rCM")],
      ["all", "All", () => DATA.two],
    ];

    const setCount = () => Math.max(1, Math.ceil(state.list.length / SLOTS));
    // No wrap-around: a family with three clips shows three tiles, not the same
    // three repeated to fill nine. Padding the grid with duplicates would imply
    // more samples than exist.
    const itemAt = (set, slot) => {
      const i = set * SLOTS + slot;
      return i < state.list.length ? state.list[i] : null;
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

    root.addEventListener("mouseenter", () => {
      state.hover = true;
    });
    root.addEventListener("mouseleave", () => {
      state.hover = false;
      state.elapsed = 0;
    });
    root.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      if (!wall.contains(document.activeElement) && document.activeElement !== root) return;
      e.preventDefault();
      goTo(state.set + (e.key === "ArrowRight" ? 1 : -1));
    });

    function loop(now) {
      const dt = state.last ? Math.min(0.05, (now - state.last) / 1000) : 0.016;
      state.last = now;
      const stalled = !state.playing || state.hover || !state.visible || reduceMotion;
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
  /* 02 · photo wall                                                         */
  /* ====================================================================== */

  (function wall() {
    const host = document.getElementById("wallGroups");
    if (!host) return;

    let current = null; // the one playing card

    function stopCurrent() {
      if (!current) return;
      const v = current.querySelector(".vcard__video");
      if (v) {
        v.pause();
        v.removeAttribute("src");
        v.load();
      }
      current.classList.remove("is-playing");
      current = null;
    }

    function play(card, item) {
      if (current === card) {
        stopCurrent();
        return;
      }
      stopCurrent();
      let v = card.querySelector(".vcard__video");
      if (!v) {
        v = el("video", "vcard__video");
        v.muted = true;
        v.loop = true;
        v.playsInline = true;
        v.setAttribute("playsinline", "");
        v.preload = "none";
        card.appendChild(v);
      }
      v.src = VID + item.v;
      card.classList.add("is-playing");
      current = card;
      v.play().catch(() => {});
    }

    const groups = new Map();
    DATA.four.forEach((x) => {
      const key = x.m + " \u00b7 " + x.k;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(x);
    });

    groups.forEach((items, key) => {
      const g = el("div", "vwall__group");
      const head = el("div", "vwall__ghead");
      head.innerHTML =
        '<span class="vwall__gname">' + key + "</span>" +
        '<span class="vwall__gnote">4-step reference vs. our 2-step \u00b7 ' + items.length + " clips</span>";
      g.appendChild(head);

      const row = el("div", "vwall__row");
      items.forEach((item) => {
        const card = el("figure", "vcard");
        card.dataset.title = item.t;
        card.innerHTML =
          '<img class="vcard__poster" alt="" loading="lazy" decoding="async" src="' +
          POS + item.p + '">' +
          '<button class="vcard__play" type="button" aria-label="Play this comparison"><i>' +
          ICON.play +
          "</i></button>" +
          '<figcaption class="vcard__cap">' + item.t + "</figcaption>";

        const btn = card.querySelector(".vcard__play");
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          play(card, item);
        });
        card.addEventListener("click", () => play(card, item));
        card.addEventListener("dblclick", () =>
          openLightbox(VID + item.v, item.t, item.m + " \u00b7 " + item.k, CAPTION_PAIR)
        );

        row.appendChild(card);
      });

      g.appendChild(row);
      host.appendChild(g);
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") stopCurrent();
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
      const c = (n - 1) / 2;
      // spacing follows the card width so the fan keeps its shape at any size
      const cw = cards[0].offsetWidth || 200;
      // cards must OVERLAP: a held hand shows each title strip but hides the
      // rest of the card behind it. 0.42 puts roughly 58 % of a card under the
      // next one at rest, which still leaves every visual grid recognisable.
      const gap = cw * 0.42;
      const tilt = 6.4;

      cards.forEach((wrap, i) => {
        const d = i - c;
        let rot = d * tilt;
        let tx = d * gap;
        let ty = Math.abs(d) * 9;
        let sc = 1;
        let z = 20 - Math.round(Math.abs(d) * 2);

        if (active >= 0) {
          if (i === active) {
            rot = 0;
            ty = -Math.max(30, cw * 0.2);
            sc = 1.34;
            z = 60;
          } else {
            // neighbours fan outward, so the drawn card clears its neighbours
            const side = i < active ? -1 : 1;
            const spread = 1 - Math.abs(i - active) * 0.18;
            tx += side * gap * 0.5 * Math.max(0.45, spread);
            ty += 7;
            sc = 0.96;
            z = 20 - Math.round(Math.abs(d) * 2);
          }
        }

        wrap.style.setProperty("--rot", rot.toFixed(2) + "deg");
        wrap.style.setProperty("--tx", tx.toFixed(1) + "px");
        wrap.style.setProperty("--ty", ty.toFixed(1) + "px");
        wrap.style.setProperty("--sc", sc.toFixed(3));
        wrap.style.setProperty("--z", String(z));
        wrap.classList.toggle("is-front", i === active);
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
