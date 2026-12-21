// Runs the hook in a real browser (Chromium through Playwright) with a
// stand-in for LiveView: pushEvent is recorded, data attributes are the
// server's render. Run with `mix test.js` (needs Node and Playwright).
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { test, after, before } from "node:test";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = createRequire("/usr/lib/node_modules/")("playwright"));
}

const bundle = readFileSync(new URL("../../priv/static/assets/phoenix_live_flow.js", import.meta.url), "utf8");

const graph = {
  nodes: [
    { id: "a", name: "Start", x: 0, y: 0, inputs: [], outputs: ["out"] },
    { id: "b", name: "Describe", x: 300, y: 0, inputs: ["in"], outputs: ["out"] }
  ],
  edges: [{ id: "e1", from: "a", from_port: "out", to: "b", to_port: "in" }]
};

let browser, page;

before(async () => {
  browser = await chromium.launch();
});

after(async () => {
  await browser.close();
});

// Mounts the hook on a fresh page; returns nothing, events land in window.__events.
async function mount(attrs = {}, head = "") {
  page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  await page.setContent(`<html><head>${head}</head><body><div id="c" style="width:900px;height:600px;position:relative"></div></body></html>`);
  await page.addScriptTag({ content: bundle });
  await page.evaluate(({ graph, attrs }) => {
    const el = document.getElementById("c");
    el.dataset.graph = JSON.stringify(graph);
    el.dataset.readonly = "false";
    for (const [k, v] of Object.entries(attrs)) el.dataset[k] = v;
    window.__events = [];
    const hook = Object.create(window.PhoenixLiveFlowHooks.PhoenixLiveFlow);
    hook.el = el;
    hook.pushEvent = (e, p) => window.__events.push([e, p]);
    hook.pushEventTo = (t, e, p) => window.__events.push([e, p, t]);
    hook.handleEvent = () => {};
    hook.mounted();
    window.__hook = hook;
  }, { graph, attrs });
}

const events = (name) => page.evaluate((n) => window.__events.filter((e) => e[0] === n), name);

test("draws every node and edge of the graph", async () => {
  await mount();
  assert.equal(await page.locator(".plf-node").count(), 2);
  assert.equal(await page.locator(".plf-edges path").count() >= 1, true);
  assert.equal(await page.locator('.plf-node[data-node="b"] .plf-port.in').count(), 1);
  await page.close();
});

test("the injected style carries the nonce from the canvas, else from the meta tag", async () => {
  await mount({ styleNonce: "abc123" });
  assert.equal(await page.getAttribute("#plf-style", "nonce"), "abc123");
  await page.close();

  await mount({}, '<meta name="csp-nonce" content="from-meta">');
  assert.equal(await page.getAttribute("#plf-style", "nonce"), "from-meta");
  await page.close();
});

test("dragging a node sends flow:move with its new place", async () => {
  await mount();
  const box = await page.locator('.plf-node[data-node="a"]').boundingBox();
  await page.mouse.move(box.x + 40, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(box.x + 140, box.y + 72, { steps: 5 });
  await page.mouse.up();
  const moves = await events("flow:move");
  assert.equal(moves.length >= 1, true);
  const m = moves.at(-1)[1].moves.find((x) => x.id === "a");
  assert.ok(m && m.x > 0, "node a moved right");
  await page.close();
});

test("a selected node is deleted with the Delete key", async () => {
  await mount();
  const box = await page.locator('.plf-node[data-node="b"]').boundingBox();
  await page.mouse.click(box.x + 40, box.y + 12);
  assert.equal((await events("flow:select")).length >= 1, true);
  await page.keyboard.press("Delete");
  const del = await events("flow:delete");
  assert.deepEqual(del.at(-1)[1].nodes, ["b"]);
  await page.close();
});

test("a readonly canvas sends no edits", async () => {
  await mount({ readonly: "true" });
  const box = await page.locator('.plf-node[data-node="b"]').boundingBox();
  await page.mouse.click(box.x + 40, box.y + 12);
  await page.keyboard.press("Delete");
  assert.equal((await events("flow:delete")).length, 0);
  await page.close();
});

test("events go to the phx-target when one is set", async () => {
  await mount({ target: "#panel" });
  await page.evaluate(() => window.__hook.push("flow:open", { id: "a" }));
  const open = await events("flow:open");
  assert.equal(open.at(-1)[2], "#panel");
  await page.close();
});

test("a mouse wheel notch zooms; a trackpad scroll pans", async () => {
  await mount();
  const zoom = () => page.evaluate(() => window.__hook.view.zoom);
  const z0 = await zoom();
  await page.mouse.move(450, 300);
  await page.mouse.wheel(0, -100);
  await page.waitForTimeout(100);
  assert.ok((await zoom()) > z0, "zoomed in");

  const x0 = await page.evaluate(() => window.__hook.view.x);
  await page.waitForTimeout(100);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(7, 3);
  await page.waitForTimeout(100);
  assert.notEqual(await page.evaluate(() => window.__hook.view.x), x0, "panned");
  await page.close();
});

test("destroyed leaves no window listeners that still act", async () => {
  await mount();
  await page.evaluate(() => window.__hook.destroyed());
  await page.keyboard.press("Delete");
  assert.equal((await events("flow:delete")).length, 0);
  await page.close();
});
