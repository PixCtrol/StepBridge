/* ==========================================================================
   Video gallery — three regions, one file.

   01  `.vrows`  three endless marquee rows. Rows 1 and 3 drift left, row 2
       drifts right; hovering a row holds that row only. The rows carry posters,
       not videos: seventy-plus simultaneously decoding <video> elements would
       be far heavier than the comparison is worth, so the click opens the clip.
   02  `.vpile`  a scattered pile. Every frame runs its own fade cycle on its own
       phase, so the pile is always changing -- some arriving, some leaving.
       Hovering pins one; clicking opens the frame-accurate wipe.
   03  `.vstack` a stack of cards: one readable front card and three slivers
       behind it. Hovering a sliver brings that prompt forward; the rest shift
       back, so the whole deck can be cycled without a control.
   ========================================================================== */
(function () {
  "use strict";

  const dataEl = document.getElementById("videoManifest");
  const root = document.querySelector(".vgal");
  if (!dataEl || !root) return;

  const DATA = JSON.parse(dataEl.textContent);
  const VID = "assets/videos/";
  const POS = "assets/posters/";
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const el = (tag, cls, html) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  };

  const ICON = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>',
  };

  const CAPTION_PAIR =
    "Left: the base student at its own step count. Right: the same student after StepBridge, at two steps.";
  const CAPTION_SEED =
    "Rows top to bottom: SMD, DMD, DMD2, rCM, AnyFlow, StepBridge-SMD, StepBridge-DMD, StepBridge-DMD2. Columns are five seeds.";

  /* The multi-seed clips carry baked `Seed 1..5` and method-name bands: 190 of
     1638 px across and 52 of 1394 px down, measured on the frames themselves.
     The cards show a pre-cropped poster, so the player is handed the *original*
     poster plus this rect -- applying the crop to an already-cropped image would
     trim twice and cut a row of the grid. */
  const SEED_CROP = { x0: 190 / 1638, y0: 52 / 1394, x1: 1, y1: 1 };

  function openLightbox(src, title, sub, caption, poster, crop) {
    if (typeof window.SBopenVideo === "function") {
      window.SBopenVideo(src, title, sub, caption, poster, crop);
    }
  }

  /* ====================================================================== */
  /* 01 · endless rows                                                       */
  /* ====================================================================== */

  (function rows() {
    const host = document.getElementById("marqueeRows");
    const chips = document.getElementById("flowChips");
    if (!host) return;

    // px per second; slow enough to read a frame as it passes
    // px/s: slow enough that a frame can actually be read as it passes
    const SPEED = [13, 11, 12];
    const families = [
      ["all", "All", () => DATA.two],
      ["1.3B", "1.3B", () => DATA.two.filter((x) => x.m === "1.3B")],
      ["14B", "14B", () => DATA.two.filter((x) => x.m === "14B")],
    ];

    function tile(item) {
      const b = el("button", "vmtile");
      b.type = "button";
      b.title = item.t;
      b.innerHTML =
        '<span class="vmtile__shot">' +
        '<img src="' + POS + item.p + '" alt="" decoding="async">' +
        '<span class="vmtile__seam" aria-hidden="true"></span>' +
        '<span class="vmtile__tag vmtile__tag--l">2-step</span>' +
        '<span class="vmtile__tag vmtile__tag--r">+ StepBridge</span>' +
        '<span class="vmtile__play"><i>' + ICON.play + "</i></span>" +
        "</span>" +
        '<span class="vmtile__meta">' +
        '<span class="vmtile__t">' + item.t + "</span>" +
        '<span class="vmtile__k"><i>' + item.m + "</i><i>" + item.k + "</i></span>" +
        "</span>";
      b.addEventListener("click", () =>
        openLightbox(VID + item.v, item.t, item.m + " \u00b7 " + item.k, CAPTION_PAIR, POS + item.p)
      );
      return b;
    }

    function build(family) {
      const list = family === "all" ? DATA.two : DATA.two.filter((x) => x.m === family);
      if (!list.length) return;

      // round-robin keeps each row a mix of models and methods
      const buckets = [[], [], []];
      list.forEach((item, i) => buckets[i % 3].push(item));

      host.innerHTML = "";

      buckets.forEach((items, r) => {
        if (!items.length) return;

        const row = el("div", "vrow");
        row.dataset.dir = r === 1 ? "right" : "left";
        const track = el("div", "vrow__track");

        /* One "unit" must be at least a viewport wide, or translating by -50 %
           would expose a gap at the seam. Build the unit, then build a second
           identical unit after it.

           Both halves are built by calling tile() afresh. Do NOT clone with
           innerHTML: assigning innerHTML re-serialises and replaces the existing
           nodes, which silently drops every click listener attached to them. */
        const tileW = Math.min(268, Math.max(196, window.innerWidth * 0.185)) + 8;
        const perUnit = Math.max(items.length, Math.ceil((window.innerWidth + 360) / tileW));
        const unitItems = [];
        for (let c = 0; c < perUnit; c += 1) {
          const it = items[c % items.length];
          unitItems.push(it);
          track.appendChild(tile(it));
        }
        // second copy of the same unit -> seamless -50 % loop
        unitItems.forEach((it) => track.appendChild(tile(it)));

        row.appendChild(track);
        host.appendChild(row);

        const unit = track.scrollWidth / 2;
        track.style.animationDuration = Math.max(40, unit / SPEED[r]) + "s";

        /* :hover is not reachable from the keyboard, and synthetic pointer
           events do not set it either, so the row also holds while one of its
           clips has focus. */
        row.addEventListener("focusin", () => row.classList.add("is-hold"));
        row.addEventListener("focusout", () => row.classList.remove("is-hold"));
      });
    }

    if (chips) {
      families.forEach(([key, label, pick]) => {
        const b = el("button", "chip");
        b.type = "button";
        b.dataset.family = key;
        b.textContent = label;
        b.title = pick().length + " clips";
        b.classList.toggle("is-active", key === "all");
        b.addEventListener("click", () => {
          Array.from(chips.children).forEach((c) => c.classList.toggle("is-active", c === b));
          build(key);
        });
        chips.appendChild(b);
      });
    }

    build("all");

    // pause while off-screen; a marquee that keeps painting costs battery
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => root.classList.toggle("is-held", !entry.isIntersecting));
        },
        { threshold: 0.02 }
      ).observe(host);
    }

    let t = 0;
    window.addEventListener("resize", () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const active = chips && chips.querySelector(".chip.is-active");
        build(active ? active.dataset.family : "all");
      }, 220);
    });
  })();

  /* ====================================================================== */
  /* 02 · scattered pile                                                     */
  /* ====================================================================== */

  (function pile() {
    const field = document.getElementById("pileField");
    if (!field) return;

    // Hand-placed slots: left/top in %, width in px, rotation in degrees. The
    // numbers are tuned so frames overlap without covering each other's centre,
    // which is what makes it read as a pile rather than a grid.
    // Hand-placed slots, in percent. Widths are percent of the field too, so the
    // pile keeps its density when the column is narrow. Rotations alternate sign
    // so neighbours read as separate photographs rather than one broken strip.
    // Laid out for a square field. Each item's height is (w% / 3.47) of the
    // field, so a slot at y with w <= 52 must stay at or below y 76 to clear
    // the bottom edge.
    // Twelve, not twenty-five: a pile you can read. Widths are percent of the
    // field, and each frame's height is (w / 3.47), so a slot at y keeps its
    // bottom edge inside the square when y + w / 3.47 <= 100.
    // Twelve frames, spread over the whole square. Widths are percent of the
    // field and each frame's height is (w / 3.47), so a slot keeps its bottom
    // edge inside the square while y + w / 3.47 <= 100.
    const SLOTS = [
      { x: 1, y: 4, w: 46, rot: -5 },
      { x: 52, y: 2, w: 44, rot: 3 },
      { x: 4, y: 26, w: 48, rot: 4 },
      { x: 56, y: 24, w: 42, rot: -6 },
      { x: 26, y: 18, w: 30, rot: 7 },
      { x: 0, y: 50, w: 42, rot: -4 },
      { x: 46, y: 46, w: 50, rot: 5 },
      { x: 68, y: 56, w: 30, rot: -7 },
      { x: 12, y: 70, w: 40, rot: 6 },
      { x: 56, y: 74, w: 42, rot: -3 },
      { x: 30, y: 42, w: 26, rot: -8 },
      { x: 76, y: 78, w: 22, rot: 5 },
    ];

    const CYCLE = 37; // seconds per frame: brisk, but an arrival still reads as one

    /* Phases are assigned through a fixed permutation rather than in slot
       order. Slots are laid out roughly top-to-bottom, so index-order phases
       would make the visible group march down the field and leave a whole band
       empty at any instant. Scattering the phase order keeps whatever is
       visible spread over the square. */
    const PHASE_ORDER = [0, 5, 2, 8, 3, 10, 1, 6, 9, 4, 11, 7];

    SLOTS.forEach((slot, i) => {
      const item = DATA.four[i % DATA.four.length];
      const b = el("button", "vpile__item");
      b.type = "button";
      b.title = item.t;
      b.style.setProperty("--x", slot.x + "%");
      b.style.setProperty("--y", slot.y + "%");
      b.style.setProperty("--w", slot.w + "%");
      b.style.setProperty("--rot", slot.rot + "deg");
      b.style.setProperty("--z", String(10 + i));
      const phase = PHASE_ORDER.indexOf(i);
      const p = phase < 0 ? i : phase;
      b.style.setProperty("--d", (-(p * CYCLE) / SLOTS.length).toFixed(2) + "s");
      b.innerHTML =
        '<img src="' + POS + item.p + '" alt="" loading="lazy" decoding="async">' +
        '<span class="vpile__cap">' + item.t + "</span>";

      b.addEventListener("pointerenter", () => b.classList.add("is-pinned"));
      b.addEventListener("pointerleave", () => b.classList.remove("is-pinned"));
      b.addEventListener("focus", () => b.classList.add("is-pinned"));
      b.addEventListener("blur", () => b.classList.remove("is-pinned"));
      b.addEventListener("click", () => openWipe(item));

      field.appendChild(b);
    });
  })();

  /* ====================================================================== */
  /* 03 · stacked cards                                                      */
  /* ====================================================================== */

  (function stack() {
    const host = document.getElementById("cardStack");
    if (!host) return;

    const cards = [];
    const strip = [];
    let front = 0;

    DATA.seed.forEach((item, i) => {
      const b = el("button", "vstack__card");
      b.type = "button";
      b.innerHTML =
        '<span class="vstack__num">' + String(i + 1).padStart(2, "0") + "</span>" +
        '<img src="' + POS + (item.pc || item.p) + '" alt="" decoding="async">' +
        '<span class="vstack__cap">' + item.t + "</span>";
      b.setAttribute("aria-label", item.t + " \u2014 8 methods by 5 seeds");

      /* Bringing a card forward needs a deliberate gesture: hold over the
         sliver, then move right. A plain dwell is not enough -- the deck
         reshuffles under the pointer, the pointer ends up over the next sliver,
         and the stack cycles forever without the user moving at all.

         So: remember where the pointer entered, and only fire once it has moved
         ~18 px to the right. The origin is re-armed after each switch. */
      let enterX = null;
      let armed = true;

      b.addEventListener("pointerenter", (e) => {
        enterX = e.clientX;
        armed = true;
      });
      b.addEventListener("pointermove", (e) => {
        if (!armed || enterX === null) return;
        if (e.clientX - enterX < 18) return;
        armed = false;
        setFront(i);
      });
      b.addEventListener("pointerleave", () => {
        enterX = null;
        armed = true;
      });

      /* A stacked card is mostly covered by the one in front of it, so only a
         ~44 px strip is reachable. A dedicated grab strip is laid over exactly
         that strip and carries the same gesture -- otherwise the pointer lands
         on the card in front and nothing moves. */
      const grab = el("span", "vstack__grab");
      grab.setAttribute("aria-hidden", "true");
      grab.dataset.index = String(i);
      b.appendChild(grab);
      strip.push(grab);
      b.addEventListener("focus", () => setFront(i));
      b.addEventListener("click", () => {
        setFront(i);
        openLightbox(
          VID + item.v,
          item.t,
          "8 methods \u00d7 5 seeds",
          CAPTION_SEED,
          POS + item.p,
          SEED_CROP
        );
      });

      host.appendChild(b);
      cards.push(b);
    });

    function setFront(i) {
      if (i === front) return;
      front = i;
      layout();
    }

    // the peek width is a CSS clamp; read it once per layout so the two stay in
    // step when the column resizes
    let peekPx = 30;

    function measurePeek() {
      const v = parseFloat(getComputedStyle(host).getPropertyValue("--peek"));
      if (v > 0) peekPx = v;
    }

    function layout() {
      measurePeek();
      const n = cards.length;
      cards.forEach((card, i) => {
        // display position 0 = front, 1..3 = the visible slivers, >3 = hidden
        const p = (i - front + n) % n;
        const k = Math.min(p, 3);
        card.style.setProperty("--tx", k * peekPx + "px");
        card.style.setProperty("--ty", k * -4 + "px");
        card.style.setProperty("--rot", k * 1.5 + "deg");
        card.style.setProperty("--sc", (1 - k * 0.045).toFixed(3));
        card.style.setProperty("--z", String(n - k));
        card.style.setProperty("--dim", p === 0 ? "0" : String(Math.min(0.55, 0.13 * k)));
        card.classList.toggle("is-front", p === 0);
        // only the front plus the three slivers are reachable
        card.style.pointerEvents = p <= 3 ? "auto" : "none";
        // the grab strip exists only on the covered cards
        if (strip[i]) strip[i].style.display = p === 0 || p > 3 ? "none" : "block";
        card.setAttribute("aria-hidden", p > 3 ? "true" : "false");
      });
    }

    /* One delegated gesture for the whole deck.

       Why not one listener per card: the cards overlap, so a pointer that
       "moves right" may cross from one card's hit area into another's, and the
       per-element baseline gets reset before the threshold is reached. Watching
       the deck as a whole keeps a single baseline for the gesture.

       Why a nudge rather than a dwell: when a card comes forward the deck
       reshuffles under the pointer, so a dwell alone would keep promoting
       whatever slid under it, forever, without the user doing anything. */
    /* The gesture is latched to the sliver it started on.

       Requiring the pointer to still be over a grab strip on every move does
       not work: the strips are only ~24 px wide, so the nudge that triggers the
       switch also carries the pointer off the strip, and the baseline resets
       before the threshold is reached. So once a move begins on a strip, that
       strip owns the gesture until the pointer leaves the deck. */
    let originX = null;
    let pendingIdx = -1;
    let fired = false;

    const reset = () => {
      originX = null;
      pendingIdx = -1;
      fired = false;
    };

    host.addEventListener("pointermove", (e) => {
      if (fired) return;

      if (pendingIdx < 0) {
        const grab = e.target && e.target.closest ? e.target.closest(".vstack__grab") : null;
        if (!grab) return;
        pendingIdx = Number(grab.dataset.index);
        originX = e.clientX;
        return;
      }

      if (e.clientX - originX >= 3) {
        fired = true;
        setFront(pendingIdx);
      }
    });

    host.addEventListener("pointerleave", reset);

    layout();
  })();

  /* ====================================================================== */
  /* wipe dialog, opened from a frame in the pile                            */
  /* ====================================================================== */

  const dlg = document.getElementById("wipeDialog");
  const stage = document.getElementById("wipeStage");

  let wipeApi = { open: () => {} };

  if (dlg && stage) {
    const vidA = stage.querySelector(".wipe__layer--a video");
    const vidB = stage.querySelector(".wipe__layer--b video");
    const layerB = document.getElementById("wipeLayerB");
    const handle = document.getElementById("wipeHandle");
    const flipBtn = document.getElementById("wipeFlip");
    const titleEl = document.getElementById("wipeTitle");
    const subEl = document.getElementById("wipeSub");
    const strip = document.getElementById("wipeStrip");

    const state = { pos: 50, drag: false, list: [], index: 0 };

    const familyOf = (item) => DATA.four.filter((x) => x.k === item.k && x.m === item.m);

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

    wipeApi.open = function (item) {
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

      if (typeof dlg.showModal === "function") dlg.showModal();
      else dlg.setAttribute("open", "");
      document.body.classList.add("no-scroll");
      stage.focus({ preventScroll: true });
    };

    function close() {
      vidA.pause();
      vidB.pause();
      dlg.close();
      document.body.classList.remove("no-scroll");
    }

    document.getElementById("wipeClose").addEventListener("click", close);
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) close();
    });
    dlg.addEventListener("cancel", (e) => {
      e.preventDefault();
      close();
    });

    /* keep the two halves on the same frame, or the comparison lies */
    vidA.addEventListener("timeupdate", () => {
      if (!vidB.currentSrc) return;
      if (Math.abs(vidA.currentTime - vidB.currentTime) > 0.06) {
        vidB.currentTime = vidA.currentTime;
      }
    });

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
  }

  function openWipe(item) {
    wipeApi.open(item);
  }
})();
