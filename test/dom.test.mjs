import { JSDOM, VirtualConsole } from "/tmp/pw/node_modules/jsdom/lib/api.js";
import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict";
const site = path.resolve(new URL("../site", import.meta.url).pathname);
async function load(query, source) {
  const errs = [];
  const vc = new VirtualConsole(); vc.on("jsdomError", e => errs.push(String(e.stack || e))); vc.on("error", e => errs.push(String(e)));
  let html = fs.readFileSync(site + "/index.html", "utf8")
    .replace('<script src="trip.js"></script>', "<script>" + fs.readFileSync(site + "/trip.js", "utf8") + "</script>")
    .replace('<script src="source.js"></script>', "<script>" + (source || fs.readFileSync(site + "/source.js", "utf8")) + "</script>");
  const dom = new JSDOM(html, { url: "https://home-to-kelly.netlify.app/" + query, runScripts: "dangerously", virtualConsole: vc, pretendToBeVisual: true });
  await new Promise(r => setTimeout(r, 300));
  return { dom, w: dom.window, d: dom.window.document, errs };
}
const txt = (d, id) => d.getElementById(id).textContent.replace(/\s+/g, " ").trim();
// 1. Today (schedule only)
let { w, d, errs } = await load("?now=2026-12-12T00:00:00Z");
assert.deepEqual(errs, [], errs.join("\n"));
console.log("BOX(today):", txt(d, "legs"));
console.log("NOTE:", txt(d, "tznote"));
console.log("HINT:", txt(d, "maphint"));
console.log("PLANE:", d.getElementById("plane").getAttribute("transform"), d.getElementById("plane").getAttribute("class"));
assert.ok(!txt(d, "legs").includes("not available yet"), "no 'not available' outside window");
assert.equal(d.querySelectorAll("#routes path").length, 3); 
assert.equal(d.querySelectorAll(".city").length, 4);
d.querySelector('.city[data-code="LAX"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
console.log("POP(LAX):", txt(d, "pop"));
assert.ok(!d.getElementById("pop").hidden);
w.close();
// 2. Inside AA window but no source -> not available yet line on AA
({ w, d, errs } = await load("?now=2026-12-17T17:00:00Z"));
assert.deepEqual(errs, [], errs.join("\n"));
console.log("BOX(LAX layover, no live):", txt(d, "legs"));
console.log("HINT:", txt(d, "maphint"));
assert.ok(txt(d, "legs").includes("(real-time flight information not available yet)"));
w.close();
// 3. Mocked live source mid-Pacific
const src = `window.TripSource = { name: "test feed", fetchLeg: async (leg) => ({
  1: { live:true, flight:{ ident:"CPA622", scheduled_out:"2026-12-16T23:50:00Z", actual_out:"2026-12-16T23:58:00Z", actual_off:"2026-12-17T00:10:00Z", actual_on:"2026-12-17T03:40:00Z", actual_in:"2026-12-17T03:48:00Z", scheduled_in:"2026-12-17T03:45:00Z", arrival_delay:180, gate_destination:"N5", terminal_destination:"1", baggage_claim:"12" } },
  2: { live:true, flight:{ ident:"CPA884", registration:"B-KQA", aircraft_type:"B77W", scheduled_out:"2026-12-17T04:40:00Z", actual_out:"2026-12-17T05:10:00Z", actual_off:"2026-12-17T05:25:00Z", estimated_on:"2026-12-17T17:30:00Z", estimated_in:"2026-12-17T17:40:00Z", scheduled_in:"2026-12-17T17:20:00Z", departure_delay:1800, arrival_delay:1200, gate_origin:"23<script>" }, position:{ lat:45, lon:170, alt:37000, gs:520, ts:"2026-12-17T11:00:00Z" } },
  3: { live:true, flight:{ ident:"AAL2352", scheduled_out:"2026-12-17T21:13:00Z", estimated_out:"2026-12-17T21:40:00Z", scheduled_in:"2026-12-17T22:46:00Z", estimated_in:"2026-12-17T23:10:00Z", departure_delay:1620, arrival_delay:1440 } } }[leg.n]) };`;
({ w, d, errs } = await load("?now=2026-12-17T16:30:00Z", src));
await new Promise(r => setTimeout(r, 300));
assert.deepEqual(errs, [], errs.join("\n"));
console.log("BOX(live):", txt(d, "legs"));
console.log("NOTE:", txt(d, "tznote"));
console.log("HINT:", txt(d, "maphint"));
console.log("NERD hidden?", d.getElementById("nerd").hidden, "|", txt(d, "nerdbody").slice(0, 300));
console.log("ROUTES:", [...d.querySelectorAll("#routes path")].map(p => p.getAttribute("stroke")).join(","));
d.querySelector('.city[data-code="HKG"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
console.log("POP(HKG):", txt(d, "pop"));
assert.ok(!d.getElementById("nerdbody").innerHTML.includes("<script>"), "escaped");
console.log("COUNTDOWN:", ["d","h","m","s"].map(i => txt(d, i)).join(":"));
w.close();
// 4. After landing
({ w, d, errs } = await load("?now=2026-12-18T00:00:00Z"));
console.log("HOME:", txt(d, "count"), "|", txt(d, "cap"), "|", txt(d, "maphint"));
assert.deepEqual(errs, []);
w.close();
// 5. The real source.js talking to a stand-in for the helper
const body2 = { live: true, flight: { status: "active", scheduled_out: "2026-12-17T04:40:00.000Z", actual_out: "2026-12-17T04:55:00.000Z", actual_off: "2026-12-17T05:05:00.000Z", scheduled_in: "2026-12-17T17:20:00.000Z", estimated_in: "2026-12-17T17:45:00.000Z", departure_delay: 1500, arrival_delay: 1500, gate_origin: "12" },
  position: { lat: 40.1, lon: 160.2, ts: "2026-12-17T10:58:00.000Z", seconds_since_seen: 120, altitude_ft: 36000, groundspeed_kt: 490, source: "airplanes.live" },
  aircraft: { registration: "B-KQA", model: "777 300ER", photo: "https://image.example.org/thumb/1.jpg\" onerror=\"x" }, sources: ["Aviationstack", "airplanes.live", "adsbdb"] };
const mkStub = b => `window.fetch = async (u) => { if (String(u) === "/api/leg?n=2") return { ok: true, json: async () => (${JSON.stringify(b)}) };
  return { ok: false, json: async () => ({}) }; };\n` + fs.readFileSync(site + "/source.js", "utf8");
const stub = mkStub(body2);
({ w, d, errs } = await load("?now=2026-12-17T11:00:00Z", stub));
await new Promise(r => setTimeout(r, 300));
assert.deepEqual(errs, [], errs.join("\n"));
console.log("SRC:", txt(d, "srcname"), "| NOTE:", txt(d, "tznote"), "| HINT:", txt(d, "maphint"));
assert.equal(txt(d, "srcname"), "Live");
assert.ok(txt(d, "maphint").includes("· live"));
assert.equal(d.querySelectorAll("#tznote a").length, 3);
assert.equal(d.querySelector('#tznote a[href="https://airplanes.live/"]').textContent, "airplanes.live");
assert.equal(d.querySelectorAll("#nerdbody img").length, 0, "odd photo address refused");
w.close();
body2.aircraft.photo = "https://image.example.org/thumb/1.jpg";
const stub2 = mkStub(body2);
({ w, d, errs } = await load("?now=2026-12-17T11:00:00Z", stub2));
await new Promise(r => setTimeout(r, 300));
assert.deepEqual(errs, [], errs.join("\n"));
assert.equal(d.querySelectorAll("#nerdbody img").length, 1);
console.log("NERD:", txt(d, "nerdbody").slice(0, 400));
w.close();
// 6. Full-screen map: zoom, drag, plane details, city sheet, closing
({ w, d, errs } = await load("?now=2026-12-17T11:00:00Z", stub2));
await new Promise(r => setTimeout(r, 300));
w.Element.prototype.getBoundingClientRect = function(){ return { left: 0, top: 0, right: 390, bottom: 844, width: 390, height: 844, x: 0, y: 0 }; };
const ptr = (type, id, x, y, target) => { const e = new w.MouseEvent(type, { bubbles: true, clientX: x, clientY: y }); Object.defineProperty(e, "pointerId", { value: id }); (target || d.getElementById("map")).dispatchEvent(e); };
const vb = () => d.getElementById("map").getAttribute("viewBox");
assert.equal(d.querySelector(".fsmap"), null);
d.getElementById("map").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
assert.ok(d.querySelector(".fsmap .stage svg#map"), "map moved into the full-screen view");
assert.ok(d.body.classList.contains("fsopen"));
const v0 = vb(); console.log("FS viewBox:", v0);
assert.ok(v0 && !v0.includes("NaN") && v0 !== "0 0 1000 503", "starts zoomed in on a tall screen");
// one-finger drag moves the view; the click after a drag is swallowed
ptr("pointerdown", 1, 200, 400); ptr("pointermove", 1, 150, 380); ptr("pointerup", 1, 150, 380);
assert.notEqual(vb(), v0, "drag pans");
d.getElementById("map").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
// pinch out zooms in
const w0 = +vb().split(" ")[2];
ptr("pointerdown", 1, 150, 400); ptr("pointerdown", 2, 250, 400); ptr("pointermove", 2, 350, 400); ptr("pointerup", 1, 150, 400); ptr("pointerup", 2, 350, 400);
assert.ok(+vb().split(" ")[2] < w0, "pinch zooms in");
// buttons
d.querySelector('.tools [data-a="fit"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
assert.equal(+vb().split(" ")[2], 1000, "fit shows the whole width");
d.querySelector('.tools [data-a="in"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
assert.ok(+vb().split(" ")[2] < 1000);
// tap the plane: full flight details in a sheet
await new Promise(r => setTimeout(r, 450));   // a tap right after a drag counts as part of the drag
d.getElementById("plane").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
const pt = txt(d, "pop"); console.log("PLANE POP:", pt.slice(0, 700));
assert.ok(d.querySelector(".fsmap #pop") && !d.getElementById("pop").hidden);
for (const k of ["CX 884", "Headed to Los Angeles", "% of the way", "until landing", "Altitude", "36,000 ft", "mph", "B-KQA", "Everything the flight services sent", "Departs", "Arrives"]) assert.ok(pt.includes(k), k);
assert.equal(d.querySelectorAll("#pop img.acphoto").length, 1);
// tap a city: its times replace the plane sheet
d.querySelector('.city[data-code="LAX"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
assert.ok(txt(d, "pop").startsWith("×Los Angeles"), txt(d, "pop"));
// Escape closes the sheet, then the map; the map returns to the page
d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
assert.ok(d.getElementById("pop").hidden && d.querySelector(".fsmap"));
d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
await new Promise(r => setTimeout(r, 200));
assert.equal(d.querySelector(".fsmap"), null, "map closed");
assert.ok(d.querySelector("#mapcard > svg#map") && d.querySelector("#mapcard > #pop"), "map back in the page");
assert.equal(vb(), "0 0 1000 503");
assert.ok(!d.body.classList.contains("fsopen"));
// before the window: plane sheet explains when live details start
w.close();
({ w, d, errs } = await load("?now=2026-12-12T00:00:00Z"));
w.Element.prototype.getBoundingClientRect = function(){ return { left: 0, top: 0, right: 390, bottom: 844, width: 390, height: 844, x: 0, y: 0 }; };
d.getElementById("plane").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
console.log("PLANE POP (today):", txt(d, "pop"));
assert.ok(txt(d, "pop").includes("On the ground in Penang") && txt(d, "pop").includes("start 5 hours before departure"));
assert.deepEqual(errs, [], errs.join("\n"));
w.close();
// 7. Mid-flight: the plane floats above a black dot at its true spot; the demo address shows its bar and asks for no live data
({ w, d, errs } = await load("?now=2026-12-17T10:00:00Z"));
assert.equal(d.getElementById("plane").getAttribute("class"), "flying");
assert.equal(d.getElementById("truedot").getAttribute("display"), null, "dot shown in the air");
assert.ok(d.getElementById("demobar").hidden, "no demo bar on the real page");
w.close();
({ w, d, errs } = await load("?now=2026-12-12T00:00:00Z"));
assert.equal(d.getElementById("truedot").getAttribute("display"), "none", "no dot on the ground");
w.close();
const spy = `window.__calls = 0; window.TripSource = { fetchLeg: async () => { window.__calls++; return null; } };`;
({ w, d, errs } = await load("?flyby=kjx7", spy));
await new Promise(r => setTimeout(r, 400));
assert.deepEqual(errs, [], errs.join("\n"));
assert.ok(!d.getElementById("demobar").hidden);
assert.equal(w.__calls, 0, "demo never asks for live data");
assert.ok(txt(d, "maphint").startsWith("Demo"), txt(d, "maphint"));
console.log("DEMO HINT:", txt(d, "maphint"));
w.close();
// 8. Trip photos: hidden until the flight home takes off, then a stack that opens a viewer
const manifest = { photos: [
  { f: "001.jpg", w: 1200, h: 1600, t: "2026-12-06T08:30:00", c: "Sunrise at the hotel" },
  { f: "002.jpg", w: 1600, h: 1200, t: "2026-12-09T13:05:00", c: "" },
  { f: "003.jpg", w: 800, h: 600, t: null, c: "Char kway teow" } ] };
const withPhotos = list => `window.__fetches = 0; window.fetch = async u => { window.__fetches++; return { ok: true, json: async () => (${JSON.stringify(list)}) }; };` + fs.readFileSync(site + "/source.js", "utf8");
({ w, d, errs } = await load("?now=2026-12-12T00:00:00Z", withPhotos(manifest)));
await new Promise(r => setTimeout(r, 100));
assert.equal(d.getElementById("photos").getAttribute("display"), "none", "no photos before takeoff");
assert.equal(w.__fetches, 0, "photo list not even asked for before takeoff");
w.close();
({ w, d, errs } = await load("?now=2026-12-17T10:00:00Z", withPhotos(manifest)));
await new Promise(r => setTimeout(r, 100));
assert.deepEqual(errs, [], errs.join("\n"));
const ph = d.getElementById("photos");
assert.equal(ph.getAttribute("display"), null, "photos out in the air");
assert.equal(d.getElementById("snapimg").getAttribute("href"), "photos/001.jpg");
assert.ok(txt(d, "maphint").includes("tap the photos"), txt(d, "maphint"));
ph.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
let gal = d.querySelector(".gal");
assert.ok(gal, "viewer opens"); assert.ok(!d.querySelector(".fsmap"), "photos open straight away, not the big map");
const gtxt = () => gal.textContent.replace(/\s+/g, " ").trim();
console.log("GALLERY:", gtxt());
assert.ok(gtxt().includes("1 / 3") && gtxt().includes("Sunrise at the hotel") && gtxt().includes("Sun, Dec 6 · 8:30 AM"));
assert.equal(gal.querySelector("img").getAttribute("src"), "photos/001.jpg");
gal.querySelector(".gnext").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
assert.ok(gtxt().includes("2 / 3") && gtxt().includes("Wed, Dec 9 · 1:05 PM"), gtxt());
d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowRight" }));
assert.ok(gtxt().includes("3 / 3") && gtxt().includes("Char kway teow"));
d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowRight" }));
assert.ok(gtxt().includes("1 / 3"), "wraps around");
d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowLeft" }));
assert.ok(gtxt().includes("3 / 3"));
d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape" }));
await new Promise(r => setTimeout(r, 50));
assert.ok(!d.querySelector(".gal"), "Escape closes the viewer");
// from the full-screen map too, and the map stays open after
w.Element.prototype.getBoundingClientRect = function(){ return { left: 0, top: 0, right: 390, bottom: 844, width: 390, height: 844, x: 0, y: 0 }; };
d.getElementById("map").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
assert.ok(d.querySelector(".fsmap"));
d.getElementById("photos").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
assert.ok(d.querySelector(".gal") && d.querySelector(".fsmap"));
d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape" }));
await new Promise(r => setTimeout(r, 50));
assert.ok(!d.querySelector(".gal") && d.querySelector(".fsmap"), "viewer closes first, the map stays");
assert.deepEqual(errs, [], errs.join("\n"));
w.close();
// an empty folder on the real page: no stack at all
({ w, d, errs } = await load("?now=2026-12-17T10:00:00Z", withPhotos({ photos: [] })));
await new Promise(r => setTimeout(r, 100));
assert.equal(d.getElementById("photos").getAttribute("display"), "none", "no stack without photos");
w.close();
// the demo: the stack comes out once the demo plane takes off, even with no photos yet
const jump = `const __n = Date.now; let __skip = 0; Date.now = () => __n() + __skip; window.__jump = ms => { __skip = ms; };` + withPhotos({ photos: [] });
({ w, d, errs } = await load("?flyby=kjx7", jump));
assert.equal(d.getElementById("photos").getAttribute("display"), "none", "demo starts on the ground");
w.__jump(15000); await new Promise(r => setTimeout(r, 400));
assert.equal(d.getElementById("photos").getAttribute("display"), null, "demo shows the stack in the air");
d.getElementById("photos").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
assert.ok(d.querySelector(".gal .gempty").textContent.includes("trip-photos"));
assert.deepEqual(errs, [], errs.join("\n"));
w.close();
console.log("dom tests ok");
