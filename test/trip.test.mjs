import fs from "node:fs"; import vm from "node:vm"; import assert from "node:assert/strict";
const ctx = { Intl, Date, Math, Number, String, Object, globalThis: {} }; ctx.globalThis = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL("../site/trip.js", import.meta.url), "utf8"), ctx);
const T = ctx.Trip; const at = s => Date.parse(s); const none = {1:null,2:null,3:null};
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// Schedule-only mode
let p = T.progress(at("2026-12-12T00:00:00Z"), none);
ok(p.leg === 0 && p.mode === "ground", "today: parked in Penang");
ok(p.solid.every(x => x === 0), "no solid red without live data");
p = T.progress(at("2026-12-17T01:30:00Z"), none);
ok(p.leg === 0 && p.mode === "air" && p.f > .3 && p.f < .6 && !p.live, "mid leg 1 by timetable");
p = T.progress(at("2026-12-17T04:00:00Z"), none);
ok(p.leg === 1 && p.mode === "ground", "HKG layover");
p = T.progress(at("2026-12-17T19:00:00Z"), none);
ok(p.leg === 2 && p.mode === "ground", "LAX layover");
p = T.progress(at("2026-12-17T23:30:00Z"), none);
ok(p.mode === "home", "home");
ok(T.homeAt(none) === at("2026-12-17T22:46:00Z"), "countdown target = 3:46 PM MST");
ok(T.legStatus(T.LEGS[0], null).text === "On time", "on time by default");
ok(T.windowOpensAt(T.LEGS[2]) === at("2026-12-17T16:13:00Z"), "AA window opens 5h before (8:13 AM PST)");

// Live data
const F = o => ({ live: true, flight: o, position: null });
const live = {
  1: F({ scheduled_out:"2026-12-16T23:50:00Z", actual_out:"2026-12-16T23:58:00Z", actual_off:"2026-12-17T00:10:00Z", actual_on:"2026-12-17T03:40:00Z", actual_in:"2026-12-17T03:48:00Z", scheduled_in:"2026-12-17T03:45:00Z", arrival_delay:180 }),
  2: { live:true, flight:{ scheduled_out:"2026-12-17T04:40:00Z", actual_out:"2026-12-17T05:10:00Z", actual_off:"2026-12-17T05:25:00Z", estimated_on:"2026-12-17T17:30:00Z", estimated_in:"2026-12-17T17:40:00Z", scheduled_in:"2026-12-17T17:20:00Z", departure_delay:1800, arrival_delay:1200, gate_origin:"23" },
       position:{ lat: 45.0, lon: 170.0, ts: "2026-12-17T11:00:00Z" } },
  3: F({ scheduled_out:"2026-12-17T21:13:00Z", estimated_out:"2026-12-17T21:40:00Z", scheduled_in:"2026-12-17T22:46:00Z", estimated_in:"2026-12-17T23:10:00Z", departure_delay:1620, arrival_delay:1440 }),
};
p = T.progress(at("2026-12-17T11:00:00Z"), live);
ok(p.leg === 1 && p.mode === "air" && p.live, "airborne over Pacific, live");
ok(p.solid[0] === 1 && p.solid[1] > 0.3 && p.solid[1] < 0.8, "leg1 solid, leg2 partly solid: " + p.solid[1]);
ok(T.legStatus(T.LEGS[1], live[2]).text === "In the air · Delayed 20 min", T.legStatus(T.LEGS[1], live[2]).text);
ok(T.legStatus(T.LEGS[0], live[1]).text === "Arrived · On time", "leg 1 arrived");
ok(T.legStatus(T.LEGS[2], live[3]).text === "Delayed 27 min", T.legStatus(T.LEGS[2], live[3]).text);
ok(T.homeAt(live) === at("2026-12-17T23:10:00Z"), "countdown follows live AA estimate");
// position projects near the right spot: later time moves further
const p2 = T.progress(at("2026-12-17T14:00:00Z"), live);
ok(p2.f > p.f, "plane advances between updates");
// geometry sanity
const pen = T.project(5.297, 100.277), phx = T.project(33.434, -112.012);
ok(pen.x > 0 && pen.x < 1000 && phx.x > 0 && phx.x < 1000 && phx.y > 0 && pen.y < 503, "cities inside map");
const pts = T.gcPath(T.AIRPORTS.HKG, T.AIRPORTS.LAX, 0, 1, 50);
ok(pts.every(q => q.x >= 0 && q.x <= 1000 && q.y >= 0 && q.y <= 503), "HKG-LAX arc inside map");
ok(Math.max(...pts.map(q => -q.y)) > -200, "arc bows north");
// times
ok(T.timeStr(at("2026-12-17T22:46:00Z"), "America/Phoenix") === "3:46 PM", "PHX local time");
ok(T.timeStr(at("2026-12-17T04:40:00Z"), "Asia/Hong_Kong") === "12:40 PM", "HKG local time");
ok(T.timeStr(at("2026-12-17T21:13:00Z"), "America/Los_Angeles") === "1:13 PM", "LAX local time");
ok(T.timeStr(at("2026-12-17T17:20:00Z"), "America/Los_Angeles") === "9:20 AM", "LAX arrival");
console.log("all", n, "checks passed");
