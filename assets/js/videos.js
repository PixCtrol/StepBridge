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

  /* Filled in by the rows section, which owns the video pool. Declared up here
     because that section runs immediately and would otherwise touch it while it
     is still in its temporal dead zone. */
  const hooks = { suspendPool: null, resumePool: null };

  const ICON = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>',
    expand:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" ' +
      'stroke-linecap="round" stroke-linejoin="round"><path d="M9 3H3v6M15 3h6v6M21 15v6h-6M3 15v6h6"/></svg>',
  };

  const CAPTION_PAIR =
    "Left: the base student at its own step count. Right: the same student after StepBridge, at two steps.";

  /* The eight rows of every multi-seed figure, top to bottom. The clip has these
     baked into its left band, but the player crops that band off, so the legend
     is drawn by the page instead. */
  const SEED_ROWS = [
    "SMD",
    "DMD",
    "DMD2",
    "rCM",
    "AnyFlow",
    "StepBridge SMD",
    "StepBridge DMD",
    "StepBridge DMD2",
  ];
  const CAPTION_SEED =
    "Each row is one method, each column one seed. The StepBridge rows keep the backbone and the sampler of the row above them.";

  /* The multi-seed clips carry baked `Seed 1..5` and method-name bands: 190 of
     1638 px across and 52 of 1394 px down, measured on the frames themselves.
     The cards show a pre-cropped poster, so the player is handed the *original*
     poster plus this rect -- applying the crop to an already-cropped image would
     trim twice and cut a row of the grid. */
  const SEED_CROP = { x0: 190 / 1638, y0: 52 / 1394, x1: 1, y1: 1 };

  /* `posterOverride` is used for the seed grids: their card shows a pre-cropped
     image, so the player should start from that exact file rather than from the
     uncropped original with a CSS trim (which flashes the baked white band
     during the morph). The video still needs the CSS crop -- its bands are
     burned into the pixels. */
  /* `expectRatio` is the shape the dialog should take immediately, before the
     clip reports its own dimensions. Callers always know it: the pair clips are
     1664x480 and the seed grids are 1062x986 after cropping. */
  function openLightbox(src, title, sub, caption, poster, crop, legendRows, source, posterOverride, expectRatio) {
    if (typeof window.SBopenVideo === "function") {
      window.SBopenVideo(
        src, title, sub, caption, posterOverride || poster, crop, legendRows, source, expectRatio
      );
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
    /* One observer for every tile, created once and reused across builds. The
       rootMargin gives a tile a head start: it is asked for a slot a little
       before it is fully on screen, so the swap happens off-camera. */
    const IO = (function makeIO() {
      if (!("IntersectionObserver" in window)) return { observe() {}, disconnect() {} };
      return new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            const node = entry.target;
            // the record carries the geometry: no need to force a layout later
            node._rect = entry.boundingClientRect;
            if (entry.isIntersecting) {
              // an element that wrapped in the marquee arrives back here at once
              cancelDemote(node);
              if (!POOL.live.has(node) && !POOL.suspended) POOL.waiting.add(node);
            } else {
              POOL.waiting.delete(node);
              demote(node);
            }
          });
          rebalance();
        },
        { rootMargin: "220px 0px", threshold: 0.01 }
      );
    })();

    const families = [
      ["all", "All", () => DATA.two],
      ["1.3B", "1.3B", () => DATA.two.filter((x) => x.m === "1.3B")],
      ["14B", "14B", () => DATA.two.filter((x) => x.m === "14B")],
    ];

    /* ---- the live pool -------------------------------------------------
       A tile owns a poster and, once promoted, a <video>. Only POOL.limit tiles
       hold a decoder at a time; the rest fall back to the poster and are
       promoted as soon as a slot frees up or they drift toward the centre. */

    /* true while the rows are on screen; the watchdog consults it so an
       off-screen gallery costs nothing */
    let galleryVisible = false;

    const POOL = {
      limit: 12,
      /* Set while a dialog is open. Every path that would hand out a decoder
         checks this: the watchdog in particular was refilling the pool 1.4 s
         after a suspend released it, so nineteen decoders came straight back
         and the enlarged clip competed with them. */
      suspended: false,
      live: new Map(), // tile -> video
      waiting: new Set(), // tiles that want a slot
      reduced:
        window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
        (navigator.connection && navigator.connection.saveData === true),
    };

    /* Sized to cover what is actually on screen. The three rows put ~19 tiles
       in view at 1440 px, so a 12-slot pool left seven of them sitting on their
       posters -- which is what "some of them never play" looked like. */
    function poolLimit() {
      const vw = window.innerWidth;
      if (vw < 760) return 4;
      if (vw < 1180) return 10;
      return 20;
    }
    POOL.limit = poolLimit();

    // how central a tile is: 0 at the viewport centre, larger toward the edges
    function centrality(node) {
      const r = node.getBoundingClientRect();
      const cx = window.innerWidth / 2;
      const cy = window.innerHeight / 2;
      const dx = r.left + r.width / 2 - cx;
      const dy = r.top + r.height / 2 - cy;
      return Math.hypot(dx, dy);
    }

    function promote(node) {
      const v = node._video;
      if (!v) return;
      if (POOL.live.has(node)) return;
      if (POOL.live.size >= POOL.limit) {
        POOL.waiting.add(node);
        return;
      }
      POOL.waiting.delete(node);
      POOL.live.set(node, v);

      if (!v.getAttribute("src")) {
        v.setAttribute("src", node._src);
        v.load();
      }
      const go = () => {
        if (!POOL.live.has(node)) return;
        const p = v.play();
        if (p && p.catch) p.catch(() => {});
      };
      if (v.readyState >= 2) go();
      else v.addEventListener("canplay", go, { once: true });
    }

    /* Deferred demote. A wrap in the marquee looks like an exit followed one
       frame later by an entry at the far edge, and acting on the exit throws
       away a warm decoder for nothing. */
    const GRACE_MS = 1600;

    function demote(node) {
      if (!node.isConnected) {
        release(node);
        return;
      }
      if (node._demoteTimer) return;
      node._demoteTimer = setTimeout(() => {
        node._demoteTimer = 0;
        release(node);
      }, GRACE_MS);
    }

    function cancelDemote(node) {
      if (node._demoteTimer) {
        clearTimeout(node._demoteTimer);
        node._demoteTimer = 0;
      }
    }

    /* The actual teardown: pausing is not enough, the src has to go or the
       decoder stays resident. */
    function release(node) {
      POOL.waiting.delete(node);
      node.classList.remove("is-video");
      const v = node._video;
      if (!v) return;
      POOL.live.delete(node);
      v.pause();
      if (v.getAttribute("src")) {
        v.removeAttribute("src");
        v.load();
      }
    }

    /* Fill free slots, nearest the centre first. Deliberately no eviction: a
       stable live set is worth more than an optimally-placed one, because every
       eviction costs a reload and is visible. */
    function rebalance() {
      if (POOL.suspended) return;
      if (POOL.live.size >= POOL.limit) {
        // drop stale waiters that have left the document
        POOL.waiting.forEach((node) => {
          if (!node.isConnected) POOL.waiting.delete(node);
        });
        return;
      }
      const free = POOL.limit - POOL.live.size;
      const ranked = Array.from(POOL.waiting)
        .filter((node) => node.isConnected && !POOL.live.has(node))
        .sort((a, b) => centrality(a) - centrality(b));

      for (let i = 0; i < ranked.length && i < free; i += 1) {
        promote(ranked[i]);
      }

      POOL.waiting.forEach((node) => {
        if (!node.isConnected) POOL.waiting.delete(node);
      });
    }

    function tile(item) {
      const b = el("button", "vmtile");
      b.type = "button";
      b.title = item.t;
      b.innerHTML =
        '<span class="vmtile__shot">' +
        '<img src="' + POS + item.p + '" alt="" decoding="async">' +
        '<video class="vmtile__video" muted loop playsinline preload="none" ' +
        'aria-hidden="true"></video>' +
        '<span class="vmtile__seam" aria-hidden="true"></span>' +
        '<span class="vmtile__tag vmtile__tag--l">2-step</span>' +
        '<span class="vmtile__tag vmtile__tag--r">+ StepBridge</span>' +
        '<span class="vmtile__play"><i>' + ICON.expand + "</i></span>" +
        "</span>" +
        '<span class="vmtile__meta">' +
        '<span class="vmtile__t">' + item.t + "</span>" +
        '<span class="vmtile__k"><i>' + item.m + "</i><i>" + item.k + "</i></span>" +
        "</span>";

      const v = b.querySelector(".vmtile__video");
      b._video = v;
      b._src = VID + item.v;
      v.muted = true;

      /* the poster is already on screen, so there is nothing to wait for: the
         clip simply fades in under the same labels when its first frame is
         decoded. That is the whole "smooth" trick -- no black frame, ever. */
      v.addEventListener("playing", () => b.classList.add("is-video"));
      v.addEventListener("pause", () => b.classList.remove("is-video"));
      v.addEventListener("emptied", () => b.classList.remove("is-video"));
      v.addEventListener("ended", () => {
        // `loop` should handle this, but a stalled seek leaves the frame frozen
        try {
          v.currentTime = 0;
        } catch (e) {}
        const p = v.play();
        if (p && p.catch) p.catch(() => {});
      });

      b.addEventListener("pointerenter", () => {
        if (window.SBpreload) window.SBpreload(VID + item.v);
      });
      b.addEventListener("focus", () => {
        if (window.SBpreload) window.SBpreload(VID + item.v);
      });
      b.addEventListener("click", () =>
        openLightbox(VID + item.v, item.t, item.m + " \u00b7 " + item.k, CAPTION_PAIR, POS + item.p, null, null, b, null, "1664 / 480")
      );
      return b;
    }

    /* ---- watchdog ------------------------------------------------------
       Reported symptom: some tiles neither played nor stopped. There was no
       reconciliation anywhere -- if a play() promise was rejected (tab switch,
       media-engine hiccup) or a demote was missed, the tile kept whatever state
       it was left in, holding a decoder while showing a frozen frame.

       This costs one pass every 1.4 s over at most twelve elements, and it makes
       the pool self-correcting instead of trusting every event to arrive. */
    let dogTimer = 0;
    function startWatchdog() {
      if (dogTimer) return;
      dogTimer = setInterval(() => {
        if (document.hidden || POOL.suspended) return;

        POOL.live.forEach((v, node) => {
          if (!node.isConnected) {
            release(node);
            return;
          }
          if (v.paused && v.readyState >= 2) {
            const p = v.play();
            if (p && p.catch) p.catch(() => {});
          }
          node.classList.toggle("is-video", !v.paused && v.readyState > 2);
        });

        // a tile showing the video class without holding a slot is a leak
        document.querySelectorAll(".vmtile.is-video").forEach((node) => {
          if (!POOL.live.has(node)) node.classList.remove("is-video");
        });

        /* Re-admit tiles that are on screen but have no decoder.

           This is the case the observer cannot see: a tile that is released
           while still intersecting never fires another entry event, so nothing
           ever asks for it back and it sits on its poster for as long as the
           row keeps it in view. Sweeping here makes coverage a property of the
           page rather than of event bookkeeping. */
        /* Admit tiles that are on screen but have no decoder.

           This used to call getBoundingClientRect() for every tile -- 74 forced
           layouts every 1.4 s, including while the gallery was far off screen.
           IntersectionObserver already reports a boundingClientRect for each
           entry, so the geometry is cached on the node and read from there; and
           the sweep is skipped entirely when the section is not visible. */
        if (POOL.live.size < POOL.limit && galleryVisible) {
          let added = false;
          document.querySelectorAll(".vmtile").forEach((node) => {
            if (POOL.live.has(node) || POOL.waiting.has(node)) return;
            const v = node._video;
            if (!v || v.getAttribute("src")) return;
            const r = node._rect;
            if (!r) return; // never seen by the observer: not a candidate
            const near =
              r.right > -120 && r.left < window.innerWidth + 120 && r.bottom > -120 && r.top < window.innerHeight + 120;
            if (near) {
              POOL.waiting.add(node);
              added = true;
            }
          });
          if (added) rebalance();
        }
      }, 1400);
    }

    function build(family) {
      const list = family === "all" ? DATA.two : DATA.two.filter((x) => x.m === family);
      if (!list.length) return;

      // round-robin keeps each row a mix of models and methods
      const buckets = [[], [], []];
      list.forEach((item, i) => buckets[i % 3].push(item));

      // every tile from the previous build is being thrown away, so their
      // decoders must be handed back before the DOM is replaced
      IO.disconnect();
      Array.from(POOL.live.keys()).forEach((n) => release(n));
      POOL.waiting.clear();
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

        /* observe each new tile: near the viewport it asks for a decoder slot,
           far from it, it gives the slot back */
        if (!POOL.reduced && "IntersectionObserver" in window) {
          track.querySelectorAll(".vmtile").forEach((t) => {
            IO.observe(t);
          });
        }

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
          entries.forEach((entry) => {
            galleryVisible = entry.isIntersecting;
            root.classList.toggle("is-held", !entry.isIntersecting);
          });
        },
        { threshold: 0.02 }
      ).observe(host);
    }

    let t = 0;
    window.addEventListener("resize", () => {
      clearTimeout(t);
      t = setTimeout(() => {
        POOL.limit = poolLimit();
        const active = chips && chips.querySelector(".chip.is-active");
        build(active ? active.dataset.family : "all");
      }, 220);
    });

    startWatchdog();

    /* Published so a dialog can hand the machine over: release every decoder
       while it is open, and refill from what is on screen when it closes. */
    hooks.suspendPool = () => {
      POOL.suspended = true;
      Array.from(POOL.live.keys()).forEach((n) => release(n));
      POOL.waiting.clear();
    };
    hooks.resumePool = () => {
      POOL.suspended = false;
      Array.from(document.querySelectorAll(".vmtile")).forEach((n) => POOL.waiting.add(n));
      rebalance();
    };

    // a tab in the background should not keep twelve decoders busy
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        Array.from(POOL.live.keys()).forEach((n) => release(n));
      } else {
        POOL.live.clear();
        Array.from(document.querySelectorAll(".vmtile")).forEach((n) => POOL.waiting.add(n));
        rebalance();
      }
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
    /* Laid out so that every frame keeps a clickable area. The previous set
       stacked six of twelve frames completely under their neighbours: those
       could not be seen, hovered or clicked at all. Eleven frames, eight
       overlapping pairs, and a measured worst-case exposure of 66 %. */
    const SLOTS = [
      { x: 0, y: 2, w: 46, rot: -4 },
      { x: 48, y: 4, w: 44, rot: 3 },
      { x: 23, y: 16, w: 28, rot: 6 },
      { x: 3, y: 25, w: 47, rot: 4 },
      { x: 50, y: 24, w: 45, rot: -5 },
      { x: 0, y: 48, w: 44, rot: -3 },
      { x: 46, y: 44, w: 48, rot: 5 },
      { x: 70, y: 57, w: 26, rot: -7 },
      { x: 5, y: 67, w: 46, rot: 4 },
      { x: 55, y: 64, w: 44, rot: -6 },
      { x: 28, y: 85, w: 36, rot: 3 },
    ];

    const CYCLE = 37; // seconds per frame: brisk, but an arrival still reads as one

    /* Phases are assigned through a fixed permutation rather than in slot
       order. Slots are laid out roughly top-to-bottom, so index-order phases
       would make the visible group march down the field and leave a whole band
       empty at any instant. Scattering the phase order keeps whatever is
       visible spread over the square. */
    const phaseOf = (i) => (i * 5) % SLOTS.length;

    /* Which frames are currently clickable.

       The CSS animation carries only opacity, which the compositor can run on
       its own. Hit-testing still has to follow the same schedule, so each frame
       is given a class while it is in its visible window. Recomputed four times
       a second: eleven style writes, against the eleven style-and-layout writes
       per frame that animating `visibility` used to cause. */
    const CYCLE_S = 37;
    const PHASES = [];

    function updateHitWindows() {
      const now = performance.now() / 1000;
      for (let i = 0; i < PHASES.length; i += 1) {
        const ph = PHASES[i];
        // the keyframes are visible from 12 % to 64 %, fading out by 76 %
        const t = ((((now - ph.delay) % CYCLE_S) + CYCLE_S) % CYCLE_S) / CYCLE_S;
        // the keyframes hold opacity above zero from 11 % to 78 %
        const shown = t >= 0.11 && t <= 0.78;
        if (shown !== ph.shown) {
          ph.shown = shown;
          ph.node.classList.toggle("is-shown", shown);
        }
      }
    }
    setInterval(updateHitWindows, 250);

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
      // the stride permutes the phases, so whatever is visible is spread out
      b.style.setProperty("--d", (-(phaseOf(i) * CYCLE) / SLOTS.length).toFixed(2) + "s");
      b.innerHTML =
        '<img src="' + POS + item.p + '" alt="" loading="lazy" decoding="async">' +
        '<span class="vpile__tags">' +
        '<span class="vpile__tag vpile__tag--l">2-step</span>' +
        '<span class="vpile__tag vpile__tag--r">4-step</span>' +
        "</span>" +
        '<span class="vpile__meta">' +
        "<b>" + item.t + "</b>" +
        "<i>" + item.m + "</i>" +
        "<i>" + item.k + "</i>" +
        "</span>";

      b.addEventListener("pointerenter", () => {
        b.classList.add("is-pinned");
        if (window.SBpreload) window.SBpreload(VID + item.v);
      });
      b.addEventListener("pointerleave", () => b.classList.remove("is-pinned"));
      b.addEventListener("focus", () => b.classList.add("is-pinned"));
      b.addEventListener("blur", () => b.classList.remove("is-pinned"));
      b.addEventListener("click", () => openWipe(item, b));
      PHASES.push({
        node: b,
        delay: parseFloat(b.style.getPropertyValue("--d")) || 0,
        shown: false,
      });

      field.appendChild(b);
    });
  })();

  /* ====================================================================== */
  /* 02b · starfield                                                        */
  /* ====================================================================== */

  (function starfield() {
    const field = document.getElementById("pileField");
    const canvas = field && field.querySelector(".vpile__sky");
    if (!canvas) return;

    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // colour temperatures: warm white, cool blue, pale gold
    const TINTS = [
      [255, 250, 238],
      [206, 220, 255],
      [255, 226, 186],
    ];

    const SPRITE = 96; // logical size of one cached sparkle

    /* ---- sprite: one four-point sparkle plus its halo ---- */
    function makeSprite(rgb) {
      const c = document.createElement("canvas");
      c.width = SPRITE;
      c.height = SPRITE;
      const g = c.getContext("2d");
      const m = SPRITE / 2;
      const [r, gr, b] = rgb;

      // halo
      const halo = g.createRadialGradient(m, m, 0, m, m, m);
      halo.addColorStop(0, `rgba(${r}, ${gr}, ${b}, 0.95)`);
      halo.addColorStop(0.18, `rgba(${r}, ${gr}, ${b}, 0.5)`);
      halo.addColorStop(0.45, `rgba(${r}, ${gr}, ${b}, 0.12)`);
      halo.addColorStop(1, `rgba(${r}, ${gr}, ${b}, 0)`);
      g.fillStyle = halo;
      g.fillRect(0, 0, SPRITE, SPRITE);

      // four-point sparkle: straight spikes with concave sides
      const spike = m * 0.94;
      const waist = m * 0.13;
      g.beginPath();
      g.moveTo(m, m - spike);
      g.quadraticCurveTo(m + waist, m - waist, m + spike, m);
      g.quadraticCurveTo(m + waist, m + waist, m, m + spike);
      g.quadraticCurveTo(m - waist, m + waist, m - spike, m);
      g.quadraticCurveTo(m - waist, m - waist, m, m - spike);
      g.closePath();
      g.fillStyle = `rgba(255, 255, 255, 0.92)`;
      g.fill();

      return c;
    }

    const sprites = TINTS.map(makeSprite);

    /* ---- the swarm ---- */
    let w = 0;
    let h = 0;
    let dpr = 1;
    let stars = [];
    let meteors = [];
    let nextMeteor = 0;
    let raf = 0;
    let last = 0;
    let visible = true;

    // a thin star's radius drives far more of the look than its count: vary it
    const rand = (a, b) => a + Math.random() * (b - a);

    function seed() {
      const n = Math.round(Math.min(92, Math.max(40, w * h / 2900)));
      stars = [];
      for (let i = 0; i < n; i++) {
        const r = rand(0.7, 2.9);
        stars.push({
          x: Math.random() * w,
          y: Math.random() * h,
          r,
          // big stars fall slower, which reads as depth
          vy: rand(7, 19) * (1.7 - r * 0.36),
          // only the brighter stars get a trail, or the sky turns to rain again
          trail: r > 1.9 && Math.random() < 0.55,
          amp: rand(6, 24),
          freq: rand(0.12, 0.4),
          phase: Math.random() * Math.PI * 2,
          tw: rand(1.8, 4.6),
          twoff: Math.random() * Math.PI * 2,
          tint: i % TINTS.length,
          spin: rand(-0.5, 0.5),
          rot: Math.random() * Math.PI,
        });
      }
    }

    function resize() {
      const rect = field.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = rect.width;
      h = rect.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
    }

    function drawStar(st, t) {
      // twinkle: a slow sine, so stars brighten and dim out of step
      const pulse = 0.5 + 0.5 * Math.sin((t / st.tw) * Math.PI * 2 + st.twoff);
      const alpha = 0.24 + pulse * 0.76;
      const size = st.r * (3.1 + pulse * 1.9);

      const sway = Math.sin((t * st.freq) + st.phase) * st.amp;
      const x = st.x + sway;
      const y = st.y;

      if (st.trail) {
        const len = size * (1.6 + pulse * 1.4);
        const g = ctx.createLinearGradient(x, y - len, x, y);
        const [r, gr, b] = TINTS[st.tint];
        g.addColorStop(0, `rgba(${r}, ${gr}, ${b}, 0)`);
        g.addColorStop(1, `rgba(${r}, ${gr}, ${b}, ${alpha * 0.55})`);
        ctx.globalAlpha = 1;
        ctx.fillStyle = g;
        ctx.fillRect(x - size * 0.1, y - len, size * 0.2, len);
      }

      ctx.globalAlpha = alpha;
      ctx.drawImage(sprites[st.tint], x - size, y - size, size * 2, size * 2);
    }

    function spawnMeteor(t) {
      // start off the top-right, travel down-left: reads as a shooting star
      meteors.push({
        x: rand(w * 0.35, w * 1.05),
        y: rand(-40, h * 0.3),
        vx: -rand(150, 260),
        vy: rand(110, 190),
        life: 0,
        ttl: rand(0.75, 1.3),
        len: rand(60, 130),
        born: t,
      });
    }

    function drawMeteor(mt) {
      const k = mt.life / mt.ttl;
      const fade = Math.sin(Math.min(1, k) * Math.PI); // in and out
      const nx = mt.vx / Math.hypot(mt.vx, mt.vy);
      const ny = mt.vy / Math.hypot(mt.vx, mt.vy);
      const tailX = mt.x - nx * mt.len;
      const tailY = mt.y - ny * mt.len;

      const grad = ctx.createLinearGradient(mt.x, mt.y, tailX, tailY);
      grad.addColorStop(0, `rgba(255, 250, 240, ${0.9 * fade})`);
      grad.addColorStop(0.35, `rgba(206, 220, 255, ${0.35 * fade})`);
      grad.addColorStop(1, "rgba(206, 220, 255, 0)");
      ctx.globalAlpha = 1;
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(mt.x, mt.y);
      ctx.lineTo(tailX, tailY);
      ctx.stroke();

      ctx.fillStyle = `rgba(255, 255, 255, ${0.95 * fade})`;
      ctx.beginPath();
      ctx.arc(mt.x, mt.y, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // 30 fps is plenty for drifting stars and halves the work; when the plate
    // leaves the viewport the loop stops scheduling frames at all
    const FRAME_MS = 1000 / 30;
    let lastDraw = 0;

    function step(now) {
      if (!visible) {
        raf = 0;
        return;
      }
      raf = requestAnimationFrame(step);
      if (now - lastDraw < FRAME_MS) return;
      lastDraw = now;

      const t = now / 1000;
      const dt = last ? Math.min(0.05, t - last) : 0.016;
      last = t;

      ctx.clearRect(0, 0, w, h);

      for (let i = 0; i < stars.length; i++) {
        const st = stars[i];
        st.y += st.vy * dt;
        // wrap with a little overlap so nothing pops at the seam
        if (st.y - 12 > h) {
          st.y = -12;
          st.x = Math.random() * w;
        }
        drawStar(st, t);
      }

      if (t > nextMeteor) {
        spawnMeteor(t);
        nextMeteor = t + rand(7, 15);
      }
      for (let i = meteors.length - 1; i >= 0; i--) {
        const mt = meteors[i];
        mt.life += dt;
        mt.x += mt.vx * dt;
        mt.y += mt.vy * dt;
        drawMeteor(mt);
        if (mt.life > mt.ttl) meteors.splice(i, 1);
      }

      ctx.globalAlpha = 1;
    }

    /* a still frame for reduced motion: same sprites, no animation */
    function paintStill() {
      ctx.clearRect(0, 0, w, h);
      stars.forEach((st, i) => drawStar(st, i * 0.37));
      ctx.globalAlpha = 1;
    }

    resize();
    // paint one frame now, before any observer has decided about visibility, so
    // the plate is never an empty rectangle (and so a screenshot or a test that
    // runs before scrolling sees a sky rather than nothing)
    paintStill();

    if (!reduce) {
      raf = requestAnimationFrame(step);
    }

    // stop painting when the plate is off screen, or the tab is hidden
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            const wasVisible = visible;
            visible = entry.isIntersecting;
            if (visible && !reduce) {
              last = 0;
              lastDraw = 0;
              if (!wasVisible && !raf) raf = requestAnimationFrame(step);
            }
          });
        },
        { threshold: 0.05 }
      ).observe(field);
    }

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) visible = false;
      else visible = true;
    });

    let rz = 0;
    window.addEventListener("resize", () => {
      clearTimeout(rz);
      rz = setTimeout(() => {
        resize();
        if (reduce) paintStill();
      }, 200);
    });

    window.addEventListener("pagehide", () => cancelAnimationFrame(raf));
  })();

  /* ====================================================================== */
  /* 03 · stacked cards                                                      */
  /* ====================================================================== */

  (function stack() {
    const host = document.getElementById("cardStack");
    if (!host) return;

    const cards = [];
    let front = 0;

    DATA.seed.forEach((item, i) => {
      const b = el("button", "vstack__card");
      b.type = "button";
      b.innerHTML =
        '<span class="vstack__num">' + String(i + 1).padStart(2, "0") + "</span>" +
        '<img src="' + POS + (item.pc || item.p) + '" alt="" decoding="async">' +
        '<span class="vstack__cap">' + item.t + "</span>";
      b.setAttribute("aria-label", item.t + " \u2014 8 methods by 5 seeds");

      b.addEventListener("pointerenter", () => {
        if (window.SBpreload) window.SBpreload(VID + item.v);
      });
      b.addEventListener("focus", () => setFront(i));
      /* Named so the nudge band can trigger it: the band covers the front
         card's right strip, and a click there must open the grid rather than
         shuffle the deck. */
      b._reveal = () => {
        setFront(i);
        openLightbox(
          VID + item.v,
          item.t,
          "8 methods \u00d7 5 seeds",
          CAPTION_SEED,
          POS + item.p,
          SEED_CROP,
          SEED_ROWS,
          b,
          POS + (item.pc || item.p),
          "1062 / 986"
        );
      };
      b.addEventListener("click", () => b._reveal());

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
    /* ---------------------------------------------------------------- */
    /* the induction band                                                */
    /* ---------------------------------------------------------------- */

    /* A single transparent strip over the whole exposed edge: from the front
       card's right border to the rightmost card's right border. Nothing is
       painted; it exists so the pointer has somewhere to land. */
    const edge = el("div", "vstack__edge");
    edge.setAttribute("aria-hidden", "true");
    host.appendChild(edge);

    /* Which card does an x position belong to? The slivers overlap, so use each
       card's genuinely visible segment: from the front card's right edge to
       that card's own right edge. Falls back to the nearest centre. */
    function cardAtX(clientX) {
      const n = cards.length;
      let best = -1;
      let bestD = Infinity;
      cards.forEach((card, i) => {
        const p = (i - front + n) % n;
        if (p === 0 || p > 3) return;
        const r = card.getBoundingClientRect();
        const d = Math.abs(clientX - r.right);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      /* The band now begins inside the front card, where there is no sliver to
         point at. A nudge that starts there means "next", which is what the
         reader intends when they push right off the card they are looking at. */
      if (best < 0) {
        const fr = cards[front] ? cards[front].getBoundingClientRect() : null;
        if (fr && clientX >= fr.left && clientX <= fr.right) return (front + 1) % n;
      }
      return best;
    }

    /* The gesture: latch on entry, then fire on the first sign of rightward
       travel. 2 px is the threshold the reader asked for -- anything larger
       feels like the deck is asleep. */
    const NUDGE = 2;
    /* ---------------------------------------------------------------- */
    /* arrows over the front card                                       */
    /* ---------------------------------------------------------------- */

    /* The wrapper is exactly the front card's box and takes no pointer events,
       so the card below stays clickable; only the buttons are hit-testable. Its
       z-index is above the band, which is what lets a click on the right arrow
       reach the button instead of promoting a sliver. */
    const nav = el("div", "vstack__nav");
    nav.setAttribute("role", "group");
    nav.setAttribute("aria-label", "Browse prompts");

    const mkArrow = (dir, label) => {
      const btn = el("button", "vstack__arrow vstack__arrow--" + dir);
      btn.type = "button";
      btn.setAttribute("aria-label", label);
      btn.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" ' +
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        (dir === "prev" ? '<path d="M15 5 8 12l7 7"/>' : '<path d="M9 5l7 7-7 7"/>') +
        "</svg>";
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const n = cards.length;
        setFront(dir === "prev" ? (front - 1 + n) % n : (front + 1) % n);
        // a deliberate action: hold the idle rotation for a moment
        host.dispatchEvent(new CustomEvent("deck:pause"));
        setTimeout(() => host.dispatchEvent(new CustomEvent("deck:resume")), 1600);
      });
      nav.appendChild(btn);
      return btn;
    };
    mkArrow("prev", "Previous prompt");
    mkArrow("next", "Next prompt");
    host.appendChild(nav);

    /* Reveal the arrows from a class rather than `:hover`.

       `:hover` is unreliable for this: with CSS alone the arrows can stay at
       `opacity: 0` while still being hit-testable, so they look missing yet
       swallow clicks. Driving it from pointer events makes the visible state
       and the interactive state the same thing. */
    const showNav = () => host.classList.add("is-hover");
    const hideNav = () => host.classList.remove("is-hover");
    host.addEventListener("pointerenter", showNav);
    host.addEventListener("pointermove", showNav);
    host.addEventListener("pointerleave", hideNav);
    host.addEventListener("focusin", showNav);
    host.addEventListener("focusout", hideNav);

    /* Re-arm immediately after each switch. The earlier version latched until
       the pointer left the band, so a reader who kept drifting had to exit and
       re-enter to advance again. Now every 2 px of rightward travel is one
       switch, with only a 50 ms guard so a single physical movement cannot fire
       twice from the same sample. */
    const COOLDOWN = 50;
    let originX = null;
    let pendingIdx = -1;
    let lastFire = 0;

    const reset = () => {
      originX = null;
      pendingIdx = -1;
    };

    edge.addEventListener("pointerenter", (e) => {
      originX = e.clientX;
      pendingIdx = cardAtX(e.clientX);
    });

    edge.addEventListener("pointermove", (e) => {
      // entering mid-band (for instance by moving in from above) still arms it
      if (originX === null) {
        originX = e.clientX;
        pendingIdx = cardAtX(e.clientX);
        return;
      }
      if (e.clientX - originX < NUDGE) return;

      const now = performance.now();
      if (now - lastFire < COOLDOWN) return;

      const target = pendingIdx >= 0 ? pendingIdx : cardAtX(e.clientX);
      if (target < 0) return;

      lastFire = now;
      setFront(target);
      // the gesture continues from here: another 2 px advances again
      originX = e.clientX;
      pendingIdx = cardAtX(e.clientX);
    });

    edge.addEventListener("pointerleave", reset);

    /* A click in the band is a control, not a dead zone -- but the band now
       starts inside the front card, so a click over that strip belongs to the
       card and must open the grid. Only clicks past the card's right border
       promote a sliver. */
    edge.addEventListener("click", (e) => {
      const fr = cards[front] ? cards[front].getBoundingClientRect() : null;
      if (fr && e.clientX < fr.right && cards[front]._reveal) {
        cards[front]._reveal();
        return;
      }
      const target = pendingIdx >= 0 ? pendingIdx : cardAtX(e.clientX);
      if (target < 0 || target === front) return;
      setFront(target);
    });

    host.addEventListener("pointerleave", reset);

    /* Idle rotation. Left alone, the deck walks itself forward one card every
       few seconds -- the same slow shuffle a stack of photographs would do.

       Any deliberate gesture pauses it for a while rather than fighting the
       reader: if they are studying a prompt, the deck must not slide out from
       under them. Interaction restarts the clock, and so does leaving the deck.
       It also stops entirely while off screen or when reduced motion is asked
       for. */
    const IDLE_MS = 4200;
    let idleTimer = 0;
    let onScreen = false;

    function scheduleIdle() {
      clearTimeout(idleTimer);
      if (!onScreen || reduceMotion) return;
      idleTimer = setTimeout(() => {
        setFront((front + 1) % cards.length);
        scheduleIdle();
      }, IDLE_MS);
    }

    function pauseIdle() {
      clearTimeout(idleTimer);
    }

    host.addEventListener("pointerenter", pauseIdle);
    edge.addEventListener("pointerenter", pauseIdle);
    edge.addEventListener("pointermove", () => {
      // moving over the edge counts as interest; restart the countdown
      scheduleIdle();
    });
    host.addEventListener("pointerleave", scheduleIdle);
    host.addEventListener("focusin", pauseIdle);
    host.addEventListener("focusout", scheduleIdle);
    host.addEventListener("click", () => {
      pauseIdle();
      setTimeout(scheduleIdle, 1200);
    });

    if ("IntersectionObserver" in window) {
      new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            onScreen = entry.isIntersecting;
            if (onScreen) scheduleIdle();
            else pauseIdle();
          });
        },
        { threshold: 0.25 }
      ).observe(host);
    }

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) pauseIdle();
      else scheduleIdle();
    });

    host.addEventListener("deck:pause", pauseIdle);
    host.addEventListener("deck:resume", scheduleIdle);

    scheduleIdle();

    layout();
  })();

  /* ---------------------------------------------------------------------- */
  /* background suspension                                                   */
  /*                                                                         */
  /* While a dialog is open the gallery is invisible behind a scrim, yet it   */
  /* was still decoding twenty clips, running three marquees and painting a    */
  /* starfield. Suspending it hands the machine to the enlarged video, which   */
  /* is the only thing the reader is looking at -- measured at 225 ms/frame    */
  /* with the background live versus 90 ms with it suspended.                */
  /* ---------------------------------------------------------------------- */

  let suspended = false;

  function suspendBackground() {
    if (suspended) return;
    suspended = true;
    document.body.classList.add("is-modal");
    if (hooks.suspendPool) hooks.suspendPool();
    // the deck should stop shuffling behind the scrim too
    const host = document.getElementById("cardStack");
    if (host) host.dispatchEvent(new CustomEvent("deck:pause"));
  }

  function resumeBackground() {
    if (!suspended) return;
    suspended = false;
    document.body.classList.remove("is-modal");
    const host = document.getElementById("cardStack");
    if (host) host.dispatchEvent(new CustomEvent("deck:resume"));
    if (hooks.resumePool) hooks.resumePool();
  }

  window.SBgallery = { suspend: suspendBackground, resume: resumeBackground };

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
      if (window.SBpreload) window.SBpreload(src);
      const go = () => {
        vidA.play().catch(() => {});
        vidB.play().catch(() => {});
      };
      go();
      vidA.addEventListener("loadeddata", go, { once: true });

      titleEl.textContent = item.t;
      subEl.innerHTML =
        '<b class="wdlg__pill wdlg__pill--model">' + item.m + "</b>" +
        '<b class="wdlg__pill wdlg__pill--method">' + item.k + "</b>" +
        '<span class="wdlg__vs">2-step StepBridge vs. 4-step reference</span>';
      fitWipeStage();
      // videoWidth is 0 until metadata lands, so the first call is a no-op;
      // size the stage again the moment the clip reports its dimensions
      vidA.addEventListener("loadedmetadata", fitWipeStage, { once: true });

      Array.from(strip.children).forEach((c, k) => c.classList.toggle("is-active", k === state.index));
    }

    wipeApi.open = function (item, source) {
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
      /* Size the stage *before* any media work, from the constant every pair
         clip shares. Waiting for metadata here meant the dialog's own opening
         queued behind two decoder inits, which is what made it feel slow. */
      const ratio = 832 / 480;
      dlg.style.setProperty("--wipe-ar", ratio);
      const zoomLevel = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
      const vh = window.innerHeight / zoomLevel;
      const maxH = Math.min(vh * 0.58, 560);
      const maxW = Math.min(820, (window.innerWidth / zoomLevel) * 0.86);
      let h = maxH;
      let w = h * ratio;
      if (w > maxW) {
        w = maxW;
        h = w / ratio;
      }
      stage.style.width = Math.round(w) + "px";
      stage.style.height = Math.round(h) + "px";
      dlg.style.width = Math.round(w) + 32 + "px";

      // open first, then fetch: the reader sees the dialog immediately
      const zoom = window.SBzoom;
      const started = zoom
        ? zoom.open(dlg, source, POS + item.p, () => stage)
        : Promise.resolve();
      if (!zoom) {
        if (typeof dlg.showModal === "function") dlg.showModal();
        else dlg.setAttribute("open", "");
        document.body.classList.add("no-scroll");
      }
      startWipeMedia(list, idx);
    };

    /* Fetch after the dialog has painted, not before it. Two rAFs put the work
       behind a real frame, so the panel and its backdrop appear immediately
       instead of waiting on two decoder inits. */
    function startWipeMedia(list, idx) {
      const begin = () => {
        load(list, idx);
        stage.focus({ preventScroll: true });
      };
      requestAnimationFrame(() => requestAnimationFrame(begin));
    }

    /* The stage takes the clip's own half-frame ratio, so the picture is never
       letterboxed and never cropped. Hard-coding 832/480 was right for today's
       files and silently wrong for any other. */
    function fitWipeStage() {
      const v = stage.querySelector(".wipe__layer--a video");
      if (!v || !v.videoWidth) return;
      const ratio = v.videoWidth / 2 / v.videoHeight;
      dlg.style.setProperty("--wipe-ar", ratio);
      const host = dlg.getBoundingClientRect();
      const zoom = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
      const vh = window.innerHeight / zoom;
      const maxH = Math.min(vh * 0.58, 560);
      const maxW = Math.min(820, (window.innerWidth / zoom) * 0.86);
      let h = maxH;
      let w = h * ratio;
      if (w > maxW) {
        w = maxW;
        h = w / ratio;
      }
      // a correction only: the stage was already sized from the constant
      if (Math.abs(w - stage.getBoundingClientRect().width) > 2) {
        stage.style.width = Math.round(w) + "px";
        stage.style.height = Math.round(h) + "px";
        dlg.style.width = Math.round(w) + 32 + "px";
      }
    }

    let wipingClosed = false;
    function close() {
      if (wipingClosed) return;
      const zoom = window.SBzoom;
      const finish = () => {
        wipingClosed = false;
        vidA.pause();
        vidB.pause();
        dlg.close();
        document.body.classList.remove("no-scroll");
        if (window.SBgallery) window.SBgallery.resume();
      };
      if (zoom && !zoom.still()) {
        wipingClosed = true;
        zoom.close(dlg, () => stage).then(finish);
      } else {
        finish();
      }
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

  function openWipe(item, source) {
    wipeApi.open(item, source);
  }
})();
