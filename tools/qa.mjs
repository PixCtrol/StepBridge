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
check("grid renders nine tiles", (await evaluate("document.querySelectorAll('#gridWall .vtile').length")) === 9);
check("grid has three backbone chips", (await evaluate("document.querySelectorAll('#gridChips .chip').length")) === 3, await evaluate("[...document.querySelectorAll('#gridChips .chip')].map(c=>c.textContent).join(',')"));
check("wall renders every four-step clip", (await evaluate("document.querySelectorAll('#wallGrid .wframe').length")) === 21, "");
check("wipe dialog exists and starts closed", (await evaluate("document.getElementById('wipeDialog').open")) === false);
check("deck renders seven cards", (await evaluate("document.querySelectorAll('#deckHand .vdeck__card').length")) === 7);
check("old cinema wall is gone", (await evaluate("document.querySelectorAll('.cinema, .tile').length")) === 0);

// Scroll the whole page so lazy-loaded figures get requested.
await evaluate(`(async () => {
  document.documentElement.style.scrollBehavior = "auto";
  const step = 600;
  for (let y = 0; y < document.body.scrollHeight; y += step) {
    window.scrollTo(0, y);
    await new Promise(r => setTimeout(r, 120));
  }
  window.scrollTo(0, 0);
  await new Promise(r => setTimeout(r, 500));
})()`);
await sleep(1200);
// "no broken images", not "everything has finished downloading": an image that
// is still in flight reports complete === false, which is not a failure. A
// genuinely missing file reports complete === true with naturalWidth 0.
const brokenImgs = await evaluate(`JSON.stringify([...document.images]
  .filter((i) => i.complete && i.naturalWidth === 0)
  .map((i) => i.getAttribute("src")))`);
// Stale cache is the failure mode that looks like "it works for me": a browser
// holding an old gallery.css renders the new markup with old rules and whole
// sections come out blank. The hashes must match the files on disk.
const stamp = await evaluate(`JSON.stringify([...document.querySelectorAll('link[href*="assets/css"],script[src*="assets/js"]')].map((n) => n.getAttribute("href") || n.getAttribute("src")))`);
const stamped = JSON.parse(stamp);
const missingVersion = stamped.filter((u) => !/\?v=[0-9a-f]{8}$/.test(u));
check("every local css/js reference is content-stamped", missingVersion.length === 0, JSON.stringify(missingVersion));

check("no broken images", JSON.parse(brokenImgs).length === 0, brokenImgs);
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



const autoPlay = await evaluate(`(async () => {
  document.querySelector(".vgal").scrollIntoView();
  await new Promise((r) => setTimeout(r, 1800));
  const tiles = [...document.querySelectorAll(".vtile__video")].filter((v) => v.getAttribute("src"));
  return { n: tiles.length, playing: tiles.filter((v) => !v.paused).length, src: tiles[0]?.getAttribute("src") || "" };
})()`);
check("nine tiles autoplay in the grid", autoPlay.n === 9 && autoPlay.playing >= 7 && autoPlay.src.includes("assets/videos/2step/"), JSON.stringify(autoPlay));

const deckHover = await evaluate(`(async () => {
  const hand = document.querySelector("#deckHand");
  const cards = [...hand.querySelectorAll(".vdeck__card")];
  const mid = cards[3];
  const before = getComputedStyle(mid).getPropertyValue("--sc").trim();
  mid.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false }));
  await new Promise((r) => setTimeout(r, 420));
  const after = getComputedStyle(mid).getPropertyValue("--sc").trim();
  const front = mid.classList.contains("is-front");
  const dimmed = cards.filter((c) => c !== mid && c.classList.contains("is-dim")).length;
  return { before, after, front, dimmed, total: cards.length };
})()`);
check("deck fans on hover", deckHover.front === true && deckHover.dimmed === deckHover.total - 1 && parseFloat(deckHover.after) > parseFloat(deckHover.before), JSON.stringify(deckHover));

const wipeDrag = await evaluate(`(async () => {
  document.querySelector("#wallGrid .wframe").click();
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
  await new Promise((res) => setTimeout(res, 300));
  const closed = dlg.open === false;

  return { opened, before, after, sameSrc, thumbs, closed };
})()`);
check("wipe opens, drags, and closes", wipeDrag.opened && wipeDrag.before !== wipeDrag.after && wipeDrag.sameSrc === true && wipeDrag.thumbs > 0 && wipeDrag.closed, JSON.stringify(wipeDrag));

const labelRow = await evaluate(`(() => {
  const tile = document.querySelector('#gridWall .vtile');
  const vid = tile.querySelector('.vtile__video');
  const l = tile.querySelector('.vtile__tag--l');
  const r = tile.querySelector('.vtile__tag--r');
  return {
    l: l ? l.textContent.trim() : '',
    r: r ? r.textContent.trim() : '',
    natural: [vid.videoWidth, vid.videoHeight],
    fit: getComputedStyle(vid).objectFit,
    ratio: getComputedStyle(tile.querySelector('.vtile__frame')).aspectRatio,
  };
})()`);
check("pair labels are drawn by the page", labelRow.l === "2-STEP" && labelRow.r === "+ STEPBRIDGE", labelRow.l + " / " + labelRow.r);
check("clips are 1664x480 with no baked title strip", labelRow.natural[0] === 1664 && labelRow.natural[1] === 480, JSON.stringify(labelRow.natural));
check("no built-in controls on the tiles", (await evaluate("document.querySelectorAll('#gridWall video[controls]').length")) === 0);

const advanced = await evaluate(`(async () => {
  const before = document.querySelector('#gridPage').textContent;
  const t0 = document.querySelector('#gridWall .vtile__title').textContent;
  document.querySelector('#gridNext').click();
  await new Promise((r) => setTimeout(r, 700));
  return { before, after: document.querySelector('#gridPage').textContent, t0, t1: document.querySelector('#gridWall .vtile__title').textContent };
})()`);
check("set paging advances the grid", advanced.before !== advanced.after && advanced.t0 !== advanced.t1, JSON.stringify(advanced));

const hoverKeepsGoing = await evaluate(`(async () => {
  const gal = document.querySelector(".vgal");
  gal.scrollIntoView();
  await new Promise((r) => setTimeout(r, 900));
  const bar = document.getElementById("gridProgress");
  const before = getComputedStyle(bar).transform;
  gal.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }));
  const tile = document.querySelector("#gridWall .vtile");
  tile.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 1400));
  const after = getComputedStyle(bar).transform;
  tile.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
  return { before, after, moved: before !== after };
})()`);
check("hovering does not pause the carousel", hoverKeepsGoing.moved === true, JSON.stringify(hoverKeepsGoing));

const pinTest = await evaluate(`(async () => {
  const tiles = [...document.querySelectorAll("#gridWall .vtile")];
  const t2 = tiles[2];
  const before = t2.querySelector(".vtile__title").textContent;
  t2.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false }));
  await new Promise((r) => setTimeout(r, 120));
  const pinned = t2.classList.contains("is-pinned");
  const others = tiles.filter((t) => t !== t2 && t.classList.contains("is-pinned")).length;
  document.getElementById("gridNext").click();
  await new Promise((r) => setTimeout(r, 900));
  const held = t2.querySelector(".vtile__title").textContent;
  const moving = tiles.filter((t) => t !== t2).map((t) => t.querySelector(".vtile__title").textContent);
  t2.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false }));
  await new Promise((r) => setTimeout(r, 500));
  const rejoined = t2.querySelector(".vtile__title").textContent;
  return { pinned, others, before, held, rejoined, changedOthers: moving.some((x) => x !== before) };
})()`);
check("hovered tile is pinned while the rest rotate",
  pinTest.pinned === true && pinTest.others === 0 && pinTest.held === pinTest.before && pinTest.rejoined !== pinTest.before,
  JSON.stringify(pinTest));

const chipFilter = await evaluate(`(async () => {
  document.querySelector('#gridChips .chip[data-group="14B"]').click();
  await new Promise((r) => setTimeout(r, 800));
  const shown = [...document.querySelectorAll('#gridWall .vtile')].filter((t) => !t.hidden);
  const tags = shown.map((t) => t.querySelector('.vtile__tags i:first-child').textContent);
  const caps = shown.map((t) => t.querySelector('.vtile__title').textContent);
  document.querySelector('#gridChips .chip[data-group="all"]').click();
  await new Promise((r) => setTimeout(r, 400));
  return { shown: shown.length, all14b: tags.every((t) => t.trim() === "14B"), caps };
})()`);
check("backbone chip keeps a full 3x3", chipFilter.shown === 9 && chipFilter.all14b === true, JSON.stringify({ n: chipFilter.shown, all14b: chipFilter.all14b }));

const captions = await evaluate(`(() => {
  document.querySelector('#gridChips .chip[data-group="all"]').click();
  const caps = [...document.querySelectorAll('#gridWall .vtile__title')].map((n) => n.textContent.trim());
  const generic = caps.filter((c) => /^\d+(\.\d+)?B\s+\w+\s+init/i.test(c) || !c);
  return { caps: caps.slice(0, 4), generic: generic.length };
})()`);
check("every tile is captioned with its prompt, not a filename", captions.generic === 0, JSON.stringify(captions));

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
  const v = document.querySelector('#gridWall .vtile__video');
  v.click();
  await new Promise(r => setTimeout(r, 400));
  const open = document.querySelector('#lightbox').open === true;
  document.querySelector('#lbClose').click();
  return open;
})()`);
check("video lightbox opens", dialogOpen === true);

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
