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
console.log("dom tests ok");
