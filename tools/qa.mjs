// Smoke-test the project page through the Chrome DevTools Protocol.
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";

const url = process.argv[2] || "http://127.0.0.1:8899/";
const port = 9334;
const profile = path.join(os.tmpdir(), "cdp-qa-" + Date.now());
const chrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const proc = spawn(chrome, [
  "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
  "--no-default-browser-check", `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`, "--window-size=1440,1000", "about:blank",
], { stdio: "ignore", detached: true });
proc.unref();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(p, init) {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}${p}`, init);
      if (res.ok) return await res.json();
    } catch {}
    await sleep(200);
  }
  throw new Error("CDP not ready");
}

await getJson("/json/version");
const target = await getJson("/json/new?" + encodeURIComponent("about:blank"), { method: "PUT" });
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let id = 0;
const pending = new Map();
const consoleErrors = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method === "Runtime.exceptionThrown") {
    consoleErrors.push(msg.params.exceptionDetails?.exception?.description || "exception");
  }
  if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
    consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description).join(" "));
  }
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
};
function send(method, params = {}) {
  const mid = ++id;
  ws.send(JSON.stringify({ id: mid, method, params }));
  return new Promise((res) => pending.set(mid, res));
}
async function evaluate(expression) {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
  return r.result?.result?.value;
}

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", {
  width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false,
});
await send("Page.navigate", { url });
await sleep(3000);

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail });
}

check("title", (await evaluate("document.title")).includes("StepBridge"));
const manifest = await evaluate("JSON.parse(document.querySelector('#videoManifest').textContent)");
const mCounts = { two: manifest.two.length, four: manifest.four.length, seed: manifest.seed.length };
check("gallery manifest loaded", mCounts.two === 37 && mCounts.four === 21 && mCounts.seed === 7, JSON.stringify(mCounts));

/* ---- 01 : endless rows ---- */
const rows = await evaluate(`(() => {
  const rs = [...document.querySelectorAll(".vrow")];
  return {
    n: rs.length,
    dirs: rs.map((r) => r.dataset.dir),
    dur: rs.map((r) => parseFloat(getComputedStyle(r.querySelector(".vrow__track")).animationDuration)),
    names: rs.map((r) => getComputedStyle(r.querySelector(".vrow__track")).animationName),
    tiles: document.querySelectorAll(".vmtile").length,
    chips: document.querySelectorAll("#flowChips .chip").length,
  };
})()`);
check("three rows drift in alternating directions",
  rows.n === 3 && rows.dirs.join() === "left,right,left" && rows.names.every((x, i) => x === "vrow-" + rows.dirs[i]),
  JSON.stringify(rows.dirs) + " " + JSON.stringify(rows.names));
check("row tracks are long enough to loop", rows.dur.every((d) => d > 30) && rows.tiles > 60, JSON.stringify(rows.dur));
check("rows drift slowly", rows.dur.every((d) => d > 150), JSON.stringify(rows.dur));
check("every drifting tile keeps its caption and badges",
  (await evaluate("document.querySelectorAll('.vmtile__meta').length")) === rows.tiles &&
  (await evaluate("document.querySelectorAll('.vmtile__k i').length")) === rows.tiles * 2);
/* The pool fills asynchronously: each promoted tile has to fetch its clip. On a
   cold cache over the network that is a few seconds for twelve files, so wait
   for the state rather than assuming a fixed delay. */
const liveState = JSON.parse(await evaluate(`(async () => {
  document.querySelector(".vzone--flow").scrollIntoView({ block: "center" });
  const playingOf = () =>
    [...document.querySelectorAll(".vmtile")].filter((t) => {
      const v = t.querySelector(".vmtile__video");
      return v && !v.paused && v.readyState > 2;
    });

  let playing = playingOf();
  for (let i = 0; i < 40 && playing.length === 0; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    playing = playingOf();
  }
  const t0 = playing.map((t) => t.querySelector(".vmtile__video").currentTime);
  await new Promise((r) => setTimeout(r, 1000));
  const t1 = playing.map((t) => t.querySelector(".vmtile__video").currentTime);
  const tiles = [...document.querySelectorAll(".vmtile")];

  return JSON.stringify({
    tiles: tiles.length,
    withPoster: tiles.filter((t) => t.querySelector("img")).length,
    playing: playing.length,
    advanced: t0.some((v, i) => t1[i] > v + 0.2),
    capped: playing.length <= 22,
  });
})()`));
check("the wall plays a bounded number of clips at once",
  liveState.playing > 0 && liveState.capped === true && liveState.withPoster === liveState.tiles,
  JSON.stringify(liveState));
check("those clips are actually advancing", liveState.advanced === true, JSON.stringify(liveState));

check("every tile on screen is actually playing", await evaluate(`(async () => {
  document.querySelector(".vzone--flow").scrollIntoView({ block: "center" });
  // give the pool time to fill and the watchdog a pass to sweep
  const onScreen = () => {
    const vh = innerHeight;
    return [...document.querySelectorAll(".vmtile")].filter((t) => {
      const r = t.getBoundingClientRect();
      return r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < vh && r.width > 40;
    });
  };
  const playingOf = (list) => list.filter((t) => {
    const v = t.querySelector(".vmtile__video");
    return v && !v.paused && v.readyState > 2;
  });

  for (let i = 0; i < 40; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    const vis = onScreen();
    if (vis.length && playingOf(vis).length === vis.length) {
      return JSON.stringify({ visible: vis.length, playing: vis.length });
    }
  }
  const vis = onScreen();
  return JSON.stringify({ visible: vis.length, playing: playingOf(vis).length, failed: true });
})()`));
const cover = JSON.parse(await evaluate(`(() => {
  const vh = innerHeight;
  const vis = [...document.querySelectorAll(".vmtile")].filter((t) => {
    const r = t.getBoundingClientRect();
    return r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < vh && r.width > 40;
  });
  const playing = vis.filter((t) => {
    const v = t.querySelector(".vmtile__video");
    return v && !v.paused && v.readyState > 2;
  });
  return JSON.stringify({ visible: vis.length, playing: playing.length });
})()`));
check("every tile on screen is playing", cover.visible > 0 && cover.playing === cover.visible, JSON.stringify(cover));

check("no decoder is starved", await evaluate(`(async () => {
  const vids = [...document.querySelectorAll(".vmtile__video")].filter(
    (v) => v.getAttribute("src") && !v.paused && v.duration
  );
  if (!vids.length) return false;
  const t0 = vids.map((v) => v.currentTime);
  const w0 = performance.now();
  await new Promise((r) => setTimeout(r, 2000));
  const elapsed = (performance.now() - w0) / 1000;
  let starved = 0;
  vids.forEach((v, i) => {
    let d = v.currentTime - t0[i];
    if (d < 0) d += v.duration; // a loop inside the window is fine
    if (d < elapsed * 0.6) starved += 1;
  });
  return starved === 0;
})()`));

check("a tile's poster survives losing its decoder", await evaluate(`(async () => {
  const tile = [...document.querySelectorAll(".vmtile")].find((t) =>
    t.querySelector(".vmtile__video")?.getAttribute("src")
  );
  if (!tile) return false;
  const v = tile.querySelector(".vmtile__video");
  v.pause();
  v.removeAttribute("src");
  v.load();
  await new Promise((r) => setTimeout(r, 300));
  const img = tile.querySelector("img");
  // the poster is a separate element and was never touched, so the tile still
  // has something to show and no black frame appears
  return !!img && img.complete && img.naturalWidth > 0;
})()`));

check("rows stop at the section column edge",
  Math.abs((await evaluate("Math.round(document.querySelector('.vrows').getBoundingClientRect().width)")) -
           (await evaluate("Math.round(document.querySelector('.vgal .wrap').getBoundingClientRect().width)"))) <= 1);

/* A real pointer, dispatched over CDP: :hover cannot be faked from script, and
   native focus() does not raise focusin in a headless window. */
await evaluate(`document.querySelector(".vzone--flow").scrollIntoView({ block: "center" })`);
await sleep(600);
const rowBox = JSON.parse(await evaluate(`(() => {
  const r = document.querySelectorAll(".vrow")[1].getBoundingClientRect();
  return JSON.stringify({ x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) });
})()`));
const beforeHold = await evaluate(`getComputedStyle(document.querySelectorAll(".vrow")[1].querySelector(".vrow__track")).animationPlayState`);
await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rowBox.x, y: rowBox.y });
await sleep(320);
const heldState = await evaluate(`JSON.stringify({
  held: getComputedStyle(document.querySelectorAll(".vrow")[1].querySelector(".vrow__track")).animationPlayState,
  others: [...document.querySelectorAll(".vrow")].filter((x, i) => i !== 1)
    .map((x) => getComputedStyle(x.querySelector(".vrow__track")).animationPlayState)
})`);
await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
await sleep(320);
const releasedState = await evaluate(`getComputedStyle(document.querySelectorAll(".vrow")[1].querySelector(".vrow__track")).animationPlayState`);
const rowHold = Object.assign({ before: beforeHold, released: releasedState }, JSON.parse(heldState));
check("hovering a row holds only that row",
  rowHold.before === "running" && rowHold.held === "paused" &&
  rowHold.others.every((x) => x === "running") && rowHold.released === "running",
  JSON.stringify(rowHold));

/* ---- 02 : scattered pile ---- */
const pile = await evaluate(`(() => {
  const items = [...document.querySelectorAll(".vpile__item")];
  const anims = items.map((i) => getComputedStyle(i).animationName);
  const delays = items.map((i) => getComputedStyle(i).animationDelay);
  const visible = items.filter((i) => getComputedStyle(i).visibility !== "hidden").length;
  const rots = items.map((i) => i.style.getPropertyValue("--rot"));
  return { n: items.length, anims, uniqDelays: new Set(delays).size, visible, uniqRots: new Set(rots).size };
})()`);
check("pile frames cycle on staggered phases",
  pile.n >= 10 && pile.anims.every((a) => a === "vpile-cycle") && pile.uniqDelays === pile.n,
  JSON.stringify({ n: pile.n, delays: pile.uniqDelays }));
check("the pile frames are cropped for display, with badges", await evaluate(`(async () => {
  let it = document.querySelector(".vpile__item");
  for (let i = 0; i < 30 && !it; i += 1) {
    await new Promise((r) => setTimeout(r, 150));
    it = document.querySelector(".vpile__item");
  }
  if (!it) return false;
  const cs = getComputedStyle(it);
  return cs.aspectRatio.replace(/\\s/g, "") === "2.6/1" &&
         it.querySelectorAll(".vpile__tag").length === 2 &&
         it.querySelectorAll(".vpile__meta i").length === 2;
})()`));
check("the wipe shows the uncropped pair", await evaluate(`(async () => {
  document.querySelector(".vpile__item").click();
  let stage = null;
  for (let i = 0; i < 40 && !stage; i += 1) {
    await new Promise((r) => setTimeout(r, 150));
    stage = document.getElementById("wipeStage");
  }
  if (!stage) return false;
  await new Promise((r) => setTimeout(r, 500));
  const box = stage.getBoundingClientRect();
  const ratio = box.width / box.height;
  const a = document.querySelector(".wipe__layer--a video");
  const b = document.querySelector(".wipe__layer--b video");
  const same = !!a && !!b && a.getAttribute("src") === b.getAttribute("src");
  const full = !a || a.videoWidth === 0 || (a.videoWidth === 1664 && a.videoHeight === 480);
  document.getElementById("wipeClose").click();
  await new Promise((r) => setTimeout(r, 400));
  // the wipe stage is the full 832x480 pair, both halves share one file, and
  // once decoded that file is the untouched 1664x480 original
  return Math.abs(ratio - 832 / 480) < 0.05 && same && full;
})()`));

check("pile is scattered, not grid-aligned", pile.uniqRots >= 6, String(pile.uniqRots));
check("pile sits on a decorated plate",
  (await evaluate("!!document.querySelector('.vframe') && document.querySelectorAll('.vframe__corner').length")) === 4);
/* Compare offsets inside each zone's own column, not viewport tops: this runs
   before the section is scrolled into view, so absolute tops are not
   comparable. The pair aligns when the plate and the front card start at the
   same offset within their columns. */
check("the two lower zones start and end together",
  await evaluate(`(() => {
    const col1 = document.querySelector(".vzone--pile").getBoundingClientRect();
    const col2 = document.querySelector(".vzone--stack").getBoundingClientRect();
    const f = document.querySelector(".vframe").getBoundingClientRect();
    const c = document.querySelector(".vstack__card.is-front").getBoundingClientRect();
    return Math.abs((f.top - col1.top) - (c.top - col2.top)) < 2 &&
           Math.abs(f.height - c.height) < 2;
  })()`));
check("the plate is as tall as the deck card and nearly as wide as the deck", await evaluate(`(() => {
  const f = document.querySelector(".vframe").getBoundingClientRect();
  const c = document.querySelector(".vstack__card.is-front").getBoundingClientRect();
  const d = document.querySelector(".vstack").getBoundingClientRect();
  return Math.abs(f.height - c.height) < 2 && f.width > c.width && f.width < d.width && f.width > c.width * 1.06;
})()`));
check("the pile sits inside its plate", await evaluate(`(() => {
  const f = document.querySelector(".vframe").getBoundingClientRect();
  const p = document.querySelector(".vpile").getBoundingClientRect();
  return p.width < f.width - 8 && p.height < f.height - 8;
})()`));
check("the floral corners are painted", await evaluate(`(() => {
  const c = [...document.querySelectorAll(".vframe__corner")];
  if (c.length !== 4) return false;
  const first = c[0].getBoundingClientRect();
  const style = getComputedStyle(c[0]);
  return style.display !== "none" && Number(style.zIndex) >= 2 && first.width > 20 && first.height > 20;
})()`));
check("the pile is restrained", (await evaluate("document.querySelectorAll('.vpile__item').length")) <= 14);
check("the deck shows the cropped grid, not the baked header",
  (await evaluate("document.querySelector('.vstack__card img').getAttribute('src')")).includes("ms-crop__"));
check("the deck keeps all its slivers inside the square", await evaluate(`(() => {
  const host = document.querySelector(".vstack").getBoundingClientRect();
  return [...document.querySelectorAll(".vstack__card")].every((c) => c.getBoundingClientRect().right <= host.right + 1);
})()`));
check("the front card dominates its square", await evaluate(`(() => {
  const host = document.querySelector(".vstack").getBoundingClientRect();
  const front = document.querySelector(".vstack__card.is-front").getBoundingClientRect();
  return front.width / host.width > 0.8;
})()`));
check("the pile cycles briskly but not frantically", await evaluate(`(() => {
  const d = parseFloat(getComputedStyle(document.querySelector(".vpile__item")).animationDuration);
  return d >= 24 && d <= 46;
})()`));
check("the plate has a painted starfield", await evaluate(`(() => {
  const cv = document.querySelector(".vpile__sky");
  if (!cv || cv.width < 100) return false;
  const g = cv.getContext("2d");
  const px = g.getImageData(0, 0, cv.width, cv.height).data;
  // count non-transparent pixels: a painted sky, not an empty canvas
  let lit = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i] > 12) lit += 1;
  return lit > 400;
})()`));
check("the rain layer is gone", await evaluate(`(() => {
  const cs = getComputedStyle(document.querySelector(".vpile"), "::after");
  return cs.animationName !== "vpile-rain" && cs.display !== "block";
})()`));
check("the deck has foreground motion", await evaluate(`(() => {
  const before = getComputedStyle(document.querySelector(".vstack"), "::before");
  const after = getComputedStyle(document.querySelector(".vstack"), "::after");
  return before.animationName === "vstack-aurora" && after.animationName === "vstack-motes";
})()`));
check("the CTA row is clear of the section rule", await evaluate(`(() => {
  const cta = document.querySelector(".cta-row").getBoundingClientRect();
  const rule = document.querySelector(".vgal").getBoundingClientRect();
  return rule.top - cta.bottom > 40;
})()`));

const pilePin = await evaluate(`(async () => {
  const item = document.querySelectorAll(".vpile__item")[3];
  item.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false }));
  await new Promise((r) => setTimeout(r, 150));
  const pinned = item.classList.contains("is-pinned");
  const anim = getComputedStyle(item).animationName;
  const z = getComputedStyle(item).zIndex;
  item.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false }));
  await new Promise((r) => setTimeout(r, 150));
  return { pinned, anim, z, released: !item.classList.contains("is-pinned") };
})()`);
check("hovering pins a pile frame", pilePin.pinned && pilePin.anim === "none" && Number(pilePin.z) > 100 && pilePin.released, JSON.stringify(pilePin));

/* ---- 03 : stacked cards ---- */
const stack = await evaluate(`(() => {
  const cards = [...document.querySelectorAll(".vstack__card")];
  const front = cards.filter((c) => c.classList.contains("is-front"));
  const slivers = cards.filter((c) => c.style.pointerEvents === "auto").length;
  return { n: cards.length, front: front.length, slivers, firstTx: cards[1] ? cards[1].style.getPropertyValue("--tx") : "" };
})()`);
check("the nudge band starts at the front card's border", await evaluate(`(() => {
  const edge = document.querySelector(".vstack__edge");
  const front = document.querySelector(".vstack__card.is-front");
  if (!edge || !front) return false;
  const er = edge.getBoundingClientRect();
  const fr = front.getBoundingClientRect();
  // the exposed edge is the region that answers: the band must begin exactly at
  // the front card's right border, not inside it
  return Math.abs(er.left - fr.right) < 2 && er.width > 40 && er.right >= fr.right;
})()`));

await evaluate(`document.querySelector(".vzone--stack").scrollIntoView({ block: "center" })`);
await sleep(600);
check("the arrows sit above the card and are clickable", await evaluate(`(async () => {
  const host = document.querySelector(".vstack");
  host.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false }));
  await new Promise((r) => setTimeout(r, 450));
  const prev = document.querySelector(".vstack__arrow--prev");
  const next = document.querySelector(".vstack__arrow--next");
  const nav = document.querySelector(".vstack__nav");
  if (!prev || !next || !nav) return false;
  const pr = prev.getBoundingClientRect();
  const stack = document.elementsFromPoint(pr.x + pr.width / 2, pr.y + pr.height / 2);
  const topmost = stack[0];
  // the arrow (or its icon) must be the topmost thing at its own centre,
  // otherwise the card below would swallow the click
  const onTop = topmost === prev || prev.contains(topmost);
  host.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false }));
  return onTop && Number(getComputedStyle(nav).zIndex) > Number(getComputedStyle(document.querySelector(".vstack__card.is-front")).zIndex);
})()`));

const arrows = JSON.parse(await evaluate(`(async () => {
  const host = document.querySelector(".vstack");
  host.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false }));
  await new Promise((r) => setTimeout(r, 500));
  const nav = document.querySelector(".vstack__nav");
  const shown = getComputedStyle(nav).visibility === "visible" && Number(getComputedStyle(nav).opacity) > 0.4;
  const before = document.querySelector(".vstack__card.is-front .vstack__cap").textContent;
  document.querySelector(".vstack__arrow--next").click();
  await new Promise((r) => setTimeout(r, 1200));
  const afterNext = document.querySelector(".vstack__card.is-front .vstack__cap").textContent;
  document.querySelector(".vstack__arrow--prev").click();
  await new Promise((r) => setTimeout(r, 1200));
  const afterPrev = document.querySelector(".vstack__card.is-front .vstack__cap").textContent;
  host.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false }));
  return JSON.stringify({ shown, before, afterNext, afterPrev,
    advanced: afterNext !== before, returned: afterPrev === before });
})()`));
check("hover shows the arrows and they step both ways",
  arrows.shown && arrows.advanced && arrows.returned, JSON.stringify(arrows));

check("the induction band reaches past the rightmost card", await evaluate(`(() => {
  const e = document.querySelector(".vstack__edge");
  if (!e) return false;
  const er = e.getBoundingClientRect();
  const front = document.querySelector(".vstack__card.is-front").getBoundingClientRect();
  const cards = [...document.querySelectorAll(".vstack__card")].map((c) => c.getBoundingClientRect());
  const maxRight = Math.max(...cards.map((r) => r.right));
  // starts at the front card's border and ends at the rightmost card's border
  return Math.abs(er.left - front.right) < 2 &&
         Math.abs(er.right - maxRight) < 2 &&
         er.height > front.height * 0.9 &&
         Number(getComputedStyle(e).zIndex) > 10;
})()`));

check("one readable card with three slivers behind", stack.n === 7 && stack.front === 1 && stack.slivers === 4, JSON.stringify(stack));

await evaluate(`document.querySelector(".vzone--stack")?.scrollIntoView({ block: "center" })`);
await sleep(700);
// the deck builds asynchronously; wait for the band rather than assuming it
let bandGeo = null;
for (let i = 0; i < 30 && !bandGeo; i += 1) {
  bandGeo = JSON.parse(await evaluate(`(() => {
    const e = document.querySelector(".vstack__edge");
    const f = document.querySelector(".vstack__card.is-front");
    if (!e || !f) return "null";
    const er = e.getBoundingClientRect();
    const fr = f.getBoundingClientRect();
    return JSON.stringify({ x: Math.round(er.left + 4), y: Math.round((fr.top + fr.bottom) / 2) });
  })()`));
  if (!bandGeo) await sleep(200);
}
if (!bandGeo) throw new Error("deck never rendered its induction band");

/* Self-contained: park the pointer far from the deck first, so no state from the
   arrow checks can leak into the gesture (an earlier version had the pointer
   left sitting inside the band, which changes where the baseline is set). */
const frontNow = () => evaluate(`document.querySelector(".vstack__card.is-front .vstack__cap").textContent`);

await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
await sleep(400);
const frontBefore = await frontNow();

// a plain dwell inside the band must change nothing
await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: bandGeo.x, y: bandGeo.y });
await sleep(800);
const afterDwell = await frontNow();

// one pixel is not a nudge
await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: bandGeo.x + 1, y: bandGeo.y });
await sleep(350);
const after1px = await frontNow();

// two pixels is
await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: bandGeo.x + 2, y: bandGeo.y });
await sleep(650);
const after2px = await frontNow();

// a further nudge fires again without leaving the band
await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: bandGeo.x + 4, y: bandGeo.y });
await sleep(650);
const after4px = await frontNow();

await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
await sleep(300);

check("a dwell alone does not reshuffle the deck", afterDwell === frontBefore, JSON.stringify({ frontBefore, afterDwell }));
check("one pixel does not fire, two do",
  after1px === frontBefore && after2px !== frontBefore,
  JSON.stringify({ frontBefore, after1px, after2px }));
check("the band re-arms without leaving it", after4px !== after2px,
  JSON.stringify({ after2px, after4px }));



/* ---- layout + the wipe dialog ---- */
check("layout is one zone above a pair", (await evaluate("getComputedStyle(document.querySelector('.vpair')).gridTemplateColumns.split(' ').length")) === 2);
check("wipe dialog starts closed", (await evaluate("document.getElementById('wipeDialog').open")) === false);

const wipeDrag = await evaluate(`(async () => {
  document.querySelectorAll(".vpile__item")[0].click();
  await new Promise((r) => setTimeout(r, 500));
  const dlg = document.getElementById("wipeDialog");
  const opened = dlg.open === true;
  const layer = document.getElementById("wipeLayerB");
  const before = layer.style.clipPath;
  const stage = document.getElementById("wipeStage");
  const r = stage.getBoundingClientRect();
  stage.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: r.left + r.width * 0.2, pointerId: 1 }));
  stage.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: r.left + r.width * 0.8, pointerId: 1 }));
  stage.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: r.left + r.width * 0.8, pointerId: 1 }));
  await new Promise((res) => setTimeout(res, 220));
  const after = layer.style.clipPath;
  const [a, b] = [document.querySelector(".wipe__layer--a video"), layer.querySelector("video")];
  const sameSrc = a.getAttribute("src") && a.getAttribute("src") === b.getAttribute("src");
  const thumbs = document.querySelectorAll("#wipeStrip .wthumb").length;
  document.getElementById("wipeClose").click();
  // closing plays the shrink first, so wait for the dialog to actually go
  let closed = false;
  for (let i = 0; i < 20 && !closed; i += 1) {
    await new Promise((res) => setTimeout(res, 120));
    closed = dlg.open === false;
  }
  return { opened, before, after, sameSrc, thumbs, closed };
})()`);
check("wipe opens, drags, and closes",
  wipeDrag.opened && wipeDrag.before !== wipeDrag.after && wipeDrag.sameSrc === true && wipeDrag.thumbs > 0 && wipeDrag.closed,
  JSON.stringify(wipeDrag));

/* ---------- page-level checks ---------- */

// Stale cache is the failure mode that looks like "works for me": a browser
// holding an old gallery.css renders new markup with old rules and whole
// sections come out blank.
const stamped = JSON.parse(await evaluate(`JSON.stringify([...document.querySelectorAll('link[href*="assets/css"],script[src*="assets/js"]')].map((n) => n.getAttribute("href") || n.getAttribute("src")))`));
const missingVersion = stamped.filter((u) => !/\?v=[0-9a-f]{8}$/.test(u));
check("every local css/js reference is content-stamped", missingVersion.length === 0, JSON.stringify(missingVersion));

// "no broken images", not "everything finished downloading": an image still in
// flight reports complete === false, which is not a failure.
const brokenImgs = JSON.parse(await evaluate(`JSON.stringify([...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.getAttribute("src")))`));
check("the hero links to code and weights", await evaluate(`(() => {
  const hrefs = [...document.querySelectorAll(".cta-row a")].map((a) => a.getAttribute("href") || "");
  return hrefs.some((h) => h.includes("arxiv.org/abs/2612.12794")) &&
         hrefs.some((h) => h.includes("github.com/PixCtrol/StepBridge")) &&
         hrefs.some((h) => h.includes("huggingface.co/VisualGenMi/StepBridge-2step-LoRA"));
})()`));

check("no broken images", brokenImgs.length === 0, JSON.stringify(brokenImgs));

check("fonts ready", await evaluate("document.fonts.status === 'loaded'"));
check("hero emblem rendered", (await evaluate("document.querySelectorAll('.emblem__svg .emblem__steps').length")) === 1);
check("wordmark present", (await evaluate("document.querySelector('.wordmark')?.textContent")) === "StepBridge");

const aff = await evaluate("document.querySelector('.affil')?.textContent || ''");
check("affiliations updated", aff.includes("MiLM Plus, Xiaomi Inc.") && aff.includes("School of Computer Science, Wuhan University"), aff.trim().slice(0, 80));
check("hero tagline present", (await evaluate("document.querySelector('.hero__tagline')?.textContent || ''")).includes("2 NFE"));

check("abstract flowchart has 4 stages", (await evaluate("document.querySelectorAll('.flow__stage[data-stage]').length")) === 4);
const refLink = await evaluate(`(async () => {
  const mark = document.querySelector('.ref-mark[data-ref="2"]');
  mark.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
  await new Promise(r => setTimeout(r, 120));
  const stage = document.querySelector('.flow__stage[data-stage="2"]');
  const lit = stage.classList.contains('is-lit');
  const others = [...document.querySelectorAll('.flow__stage')].filter(s => s !== stage && s.classList.contains('is-lit')).length;
  mark.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
  return { lit, others, marks: document.querySelectorAll('.ref-mark').length };
})()`);
check("abstract markers light their stage", refLink.lit === true && refLink.others === 0 && refLink.marks === 4, JSON.stringify(refLink));

await evaluate(`document.querySelector('.chip[data-filter="ours"]').click()`);
await sleep(200);
check("table ours filter shows 3", (await evaluate("document.querySelectorAll('#mainTable tbody tr:not(.hide)').length")) === 3);
await evaluate(`document.querySelector('.chip[data-filter="all"]').click()`);
check("table full shows 14", (await evaluate("document.querySelectorAll('#mainTable tbody tr:not(.hide)').length")) === 14);

await evaluate(`document.querySelector('.table-tab[data-table="extra"]').click()`);
await sleep(250);
check("appendix table switches", await evaluate(`document.querySelector('.table-panel[data-panel="extra"]').classList.contains('is-active') && document.querySelectorAll('.table-panel[data-panel="extra"] tbody tr').length === 6`));
await evaluate(`document.querySelector('.table-tab[data-table="14b"]').click()`);
await sleep(250);
check("14B table shows 8 rows", (await evaluate("document.querySelectorAll('.table-panel[data-panel=\"14b\"] tbody tr').length")) === 8);
await evaluate(`document.querySelector('.table-tab[data-table="core"]').click()`);

const before = await evaluate("document.documentElement.dataset.theme");
await evaluate(`document.querySelector('#themeToggle').click()`);
const after = await evaluate("document.documentElement.dataset.theme");
check("theme toggles", before !== after);

const dialogOpen = await evaluate(`(async () => {
  document.querySelector(".vmtile").click();
  await new Promise((r) => setTimeout(r, 900));
  const lb = document.querySelector("#lightbox");
  const player = lb.querySelector(".vplay");
  const v = lb.querySelector(".vplay__video");
  return JSON.stringify({
    open: lb.open === true,
    player: !!player,
    nativeControls: v ? v.controls : true,
    hasBar: !!lb.querySelector(".vplay__bar"),
    hasTrack: !!lb.querySelector(".vplay__track"),
  });
})()`);
const dlg = JSON.parse(dialogOpen);
check("video player replaces the native chrome",
  dlg.open && dlg.player && dlg.nativeControls === false && dlg.hasBar && dlg.hasTrack,
  dialogOpen);

// the poster must cross-fade into the video rather than a black hole
const fade = await evaluate(`(async () => {
  const w = document.querySelector(".vplay");
  const before = w.classList.contains("is-live");
  await new Promise((r) => setTimeout(r, 1200));
  const after = w.classList.contains("is-live");
  const poster = document.querySelector(".vplay__poster");
  const op = poster ? getComputedStyle(poster).opacity : "1";
  document.querySelector("#lbClose").click();
  return JSON.stringify({ before, after, posterOpacity: op });
})()`);
const fadeState = JSON.parse(fade);
check("the poster fades into the video", fadeState.after === true && fadeState.posterOpacity === "0", fade);

// a cropped clip is trimmed exactly once, and reports the cropped ratio
const cropTest = await evaluate(`(async () => {
  document.querySelector(".vzone--stack").scrollIntoView({ block: "center" });
  // the previous close plays a 460 ms shrink; let it finish before clicking, or
  // the two animations hand the dialog back and forth
  await new Promise((r) => setTimeout(r, 1000));
  let el = null;
  for (let attempt = 0; attempt < 3 && !el; attempt += 1) {
    const card = document.querySelector(".vstack__card.is-front");
    if (!card) break;
    card.click();
    for (let i = 0; i < 12 && !el; i += 1) {
      await new Promise((r) => setTimeout(r, 200));
      el = document.querySelector(".vplay__stage");
    }
  }
  if (!el) return "null";
  // wait for the ratio to settle; a cold fetch briefly shows the default shape
  let stage = el.getBoundingClientRect();
  for (let i = 0; i < 20; i += 1) {
    const r = el.getBoundingClientRect();
    if (Math.abs(r.width / r.height - 1.078) < 0.01) {
      stage = r;
      break;
    }
    await new Promise((r2) => setTimeout(r2, 150));
    stage = el.getBoundingClientRect();
  }
  const poster = document.querySelector(".vplay__poster");
  const crop = document.querySelector(".vplay__crop");
  document.querySelector("#lbClose").click();
  await new Promise((r) => setTimeout(r, 800));
  return JSON.stringify({
    cropped: !!crop,
    ratio: +(stage.width / stage.height).toFixed(3),
    posterSrc: poster ? poster.getAttribute("src") : "",
  });
})()`);
if (cropTest === "null") throw new Error("the seed player never mounted");
const ct = JSON.parse(cropTest);
const legendState = JSON.parse(await evaluate(`(async () => {
  document.querySelector(".vzone--stack").scrollIntoView({ block: "center" });
  await new Promise((r) => setTimeout(r, 500));
  document.querySelector(".vstack__card.is-front").click();
  let rows = [];
  for (let i = 0; i < 30 && rows.length === 0; i += 1) {
    await new Promise((r) => setTimeout(r, 200));
    rows = [...document.querySelectorAll(".vplay__legend-row")];
  }
  const stage = document.querySelector(".vplay__stage");
  let aligned = false;
  if (stage && rows.length === 8) {
    const sr = stage.getBoundingClientRect();
    aligned = rows.every((r, k) => {
      const rr = r.getBoundingClientRect();
      return Math.abs((rr.top + rr.height / 2) - (sr.top + (sr.height / 8) * (k + 0.5))) < 6;
    });
  }
  document.querySelector("#lbClose").click();
  await new Promise((r) => setTimeout(r, 700));
  return JSON.stringify({ n: rows.length, aligned, first: rows[0] ? rows[0].textContent : "" });
})()`));
check("the seed player labels all eight rows",
  legendState.n === 8 && legendState.first === "SMD" && legendState.aligned === true,
  JSON.stringify(legendState));

check("the player hugs its picture, with no dead black", await evaluate(`(async () => {
  document.querySelector(".vzone--stack").scrollIntoView({ block: "center" });
  await new Promise((r) => setTimeout(r, 500));
  document.querySelector(".vstack__card.is-front").click();
  let stage = null;
  for (let i = 0; i < 30 && !stage; i += 1) {
    await new Promise((r) => setTimeout(r, 200));
    stage = document.querySelector(".vplay__stage");
  }
  if (!stage) return false;
  await new Promise((r) => setTimeout(r, 600));
  const dlg = document.getElementById("lightbox").getBoundingClientRect();
  const st = stage.getBoundingClientRect();
  // a legend column sits between the dialog's left edge and the picture, so the
  // only slack allowed on that side is the legend's own width
  const legend = document.querySelector(".vplay__legend");
  const legendW = legend ? legend.getBoundingClientRect().width : 0;
  document.querySelector("#lbClose").click();
  await new Promise((r) => setTimeout(r, 700));
  return Math.abs(st.left - dlg.left - legendW) < 4 && Math.abs(dlg.right - st.right) < 4;
})()`));

check("both dialogs morph out of the clicked frame", await evaluate(`(async () => {
  document.querySelector(".vzone--stack").scrollIntoView({ block: "center" });
  await new Promise((r) => setTimeout(r, 500));
  document.querySelector(".vstack__card.is-front").click();
  await new Promise((r) => setTimeout(r, 160));
  const opening = !!document.querySelector(".zoomghost");
  await new Promise((r) => setTimeout(r, 1100));
  const gone = !document.querySelector(".zoomghost");
  document.querySelector("#lbClose").click();
  await new Promise((r) => setTimeout(r, 160));
  const closing = !!document.querySelector(".zoomghost");
  await new Promise((r) => setTimeout(r, 1100));
  return opening && gone && closing;
})()`));

check("the seed clip is cropped exactly once",
  // the video still needs the CSS crop (its bands are burned in), while the
  // poster is the pre-cropped file -- cropping it again would trim a second time
  ct.cropped && Math.abs(ct.ratio - 1.078) < 0.02 && ct.posterSrc.includes("ms-crop"),
  cropTest);


const imgZoom = await evaluate(`(async () => {
  document.querySelector('.figure__media[data-zoom]').click();
  await new Promise(r => setTimeout(r, 300));
  const open = document.querySelector('#lightbox').open === true;
  document.querySelector('#lbClose').click();
  return open;
})()`);
check("figure lightbox opens", imgZoom === true);

check("no console errors", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
check("no horizontal overflow (desktop)", await evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"));

const anchorOk = await evaluate(`Array.from(document.querySelectorAll('a[href^="#"]'))
  .filter(a => a.getAttribute('href').length > 1)
  .every(a => document.querySelector(a.getAttribute('href')))`);
check("internal anchors resolve", anchorOk === true);

// --- 3D step viz + architecture diagram ---
const archCanvas = await evaluate(`(() => {
  const c = document.querySelector('#archCanvas');
  if (!c) return null;
  return [c.width, c.height];
})()`);
check("architecture canvas sized", archCanvas && archCanvas[0] > 500, archCanvas ? archCanvas.join("x") : "missing");

const archPainted = await evaluate(`(() => {
  const c = document.querySelector('#archCanvas');
  const g = c.getContext('2d');
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let lit = 0;
  for (let i = 0; i < d.length; i += 16) if (d[i] + d[i+1] + d[i+2] > 120) lit++;
  return lit;
})()`);
check("architecture canvas painted", archPainted > 2000, String(archPainted));

const signalSwap = await evaluate(`(async () => {
  const c = document.querySelector('#archCanvas');
  const grab = () => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 400) sum = (sum * 31 + d[i] + d[i+1] * 3 + d[i+2] * 7) % 1000000007;
    return sum;
  };
  const before = grab();
  document.querySelector('.chip[data-signal="anchor"]').click();
  await new Promise(r => setTimeout(r, 700));
  const after = grab();
  const active = document.querySelector('.chip[data-signal="anchor"]').classList.contains('is-active');
  document.querySelector('.chip[data-signal="all"]').click();
  return { changed: before !== after, active };
})()`);
check("signal chips change the diagram", signalSwap.changed === true && signalSwap.active === true, JSON.stringify(signalSwap));

const qWindow = await evaluate(`(async () => {
  document.querySelector('#method').scrollIntoView();
  await new Promise(r => setTimeout(r, 600));
  const canvas = document.querySelector('#archCanvas');
  const g = canvas.getContext('2d');
  const d = g.getImageData(0, 0, canvas.width, canvas.height).data;
  let lit = 0;
  for (let i = 0; i < d.length; i += 40) if (d[i] + d[i+1] + d[i+2] > 220) lit++;
  return { lit, painted: canvas.width > 400 };
})()`);
check("architecture diagram is animating", qWindow.painted && qWindow.lit > 500, JSON.stringify(qWindow));

const archErr = await evaluate(`(async () => {
  const before = window.__archErrors || 0;
  await new Promise(r => setTimeout(r, 700));
  return window.__archErrors || 0;
})()`);
check("architecture canvas draws without errors", archErr === 0, String(archErr));

const localAssets = await evaluate(`JSON.stringify([...new Set([
  ...Array.from(document.images).map(i => i.getAttribute('src')),
  ...Array.from(document.querySelectorAll('video')).map(v => v.getAttribute('data-src')),
  ...Array.from(document.querySelectorAll('video[poster]')).map(v => v.getAttribute('poster')),
  'assets/css/style.css', 'assets/js/main.js', 'assets/og.png', 'assets/favicon.svg'
].filter(Boolean))])`);
let badAssets = [];
for (const asset of JSON.parse(localAssets)) {
  try {
    const res = await fetch(new URL(asset, url).href, { method: "HEAD" });
    if (!res.ok) badAssets.push(asset + " (" + res.status + ")");
  } catch (e) {
    badAssets.push(asset + " (network)");
  }
}
check("all referenced assets return 200", badAssets.length === 0, badAssets.slice(0, 4).join(", "));

// Mobile pass: real 390px viewport.
await send("Emulation.setDeviceMetricsOverride", {
  width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
  screenWidth: 390, screenHeight: 844,
});
await send("Page.reload");
await sleep(2500);
check("no horizontal overflow (390px)", await evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"));
check("mobile menu toggles", await evaluate(`(async () => {
  const btn = document.querySelector('#navToggle');
  btn.click();
  await new Promise(r => setTimeout(r, 120));
  const open = document.querySelector('#navDrawer').classList.contains('is-open');
  btn.click();
  return open;
})()`));

const failures = results.filter((r) => !r.ok);
for (const r of results) {
  console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail ? "  (" + r.detail + ")" : ""}`);
}
console.log(`\n${results.length - failures.length}/${results.length} checks passed`);
ws.close();
try { process.kill(proc.pid); } catch {}
process.exit(failures.length ? 1 : 0);
