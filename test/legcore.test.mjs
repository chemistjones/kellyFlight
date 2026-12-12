// Tests for the server-side helper (netlify/lib/legcore.mjs). Run: node test/legcore.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import * as C from "../netlify/lib/legcore.mjs";

let checks = 0;
const check = (name, fn) => { fn(); checks++; };
const H = 3600e3, M = 60e3;
const T = s => Date.parse(s);

// trip.js and the helper must agree on the schedule.
const ctx = { window: {} }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL("../site/trip.js", import.meta.url), "utf8"), ctx);
const Trip = ctx.window.Trip || ctx.Trip;
check("schedules match trip.js", () => {
  for (const l of Trip.LEGS) {
    const s = C.LEGS[l.n];
    assert.equal(s.schedOut, l.schedOut); assert.equal(s.schedIn, l.schedIn);
    assert.equal(s.from, l.from); assert.equal(s.to, l.to);
    assert.equal(s.iata, l.label.replace(/\s+/g, ""));
  }
  assert.equal(C.LEAD_MS, Trip.LEAD_MS);
});

check("time zone offsets", () => {
  const at = T("2026-12-17T00:00:00Z");
  assert.equal(C.tzOffset("Asia/Kuala_Lumpur", at), 8 * H);
  assert.equal(C.tzOffset("Asia/Hong_Kong", at), 8 * H);
  assert.equal(C.tzOffset("America/Los_Angeles", at), -8 * H);
  assert.equal(C.tzOffset("America/Phoenix", at), -7 * H);
});

// ---- fake Aviationstack ----
const fmt = (msv, shift = 0) => new Date(msv + shift).toISOString().replace(".000Z", "+00:00");
function avsRecord(leg, at, { delayMin = 0, local = false, dayShift = 0, codeshare = false } = {}) {
  const A = C.AIRPORTS;
  const so = T(leg.schedOut) + dayShift, si = T(leg.schedIn) + dayShift;
  const dep = so + delayMin * M, arr = si + delayMin * M;
  const ds = local ? C.tzOffset(A[leg.from].tz, so) : 0, as = local ? C.tzOffset(A[leg.to].tz, si) : 0;
  const status = at < dep ? "scheduled" : at < arr ? "active" : "landed";
  return {
    flight_date: new Date(so + ds).toISOString().slice(0, 10), flight_status: status,
    departure: { iata: leg.from, terminal: "1", gate: "12", delay: delayMin || null, scheduled: fmt(so, ds), estimated: fmt(dep, ds),
      actual: at >= dep - 10 * M ? fmt(dep - 10 * M, ds) : null, estimated_runway: null, actual_runway: at >= dep ? fmt(dep, ds) : null },
    arrival: { iata: leg.to, terminal: "B", gate: "40", baggage: "7", delay: null, scheduled: fmt(si, as), estimated: fmt(arr, as),
      actual: at >= arr + 8 * M ? fmt(arr + 8 * M, as) : null, estimated_runway: null, actual_runway: at >= arr ? fmt(arr, as) : null },
    airline: { name: "x" },
    flight: { iata: leg.iata, codeshared: codeshare ? { flight_iata: "XX1" } : null },
    aircraft: { registration: "B-KQA", iata: "B77W", icao24: "780A1B" },
  };
}

check("maps Aviationstack times, labelled UTC or secretly local", () => {
  const leg = C.LEGS[2], at = T("2026-12-17T10:00:00Z");
  const a = C.mapAviationstack(leg, avsRecord(leg, at, { delayMin: 20 }), at);
  const b = C.mapAviationstack(leg, avsRecord(leg, at, { delayMin: 20, local: true }), at);
  assert.deepEqual(a, b);
  assert.equal(a.scheduled_out, "2026-12-17T04:40:00.000Z");
  assert.equal(a.actual_off, "2026-12-17T05:00:00.000Z");
  assert.equal(a.departure_delay, 1200);
  assert.equal(a.arrival_delay, 1200);
  assert.equal(a.gate_origin, "12"); assert.equal(a.baggage_claim, "7"); assert.equal(a.hex, "780A1B");
  const c = C.mapAviationstack(C.LEGS[3], avsRecord(C.LEGS[3], at, { local: true }), at);
  assert.equal(c.scheduled_in, "2026-12-17T22:46:00.000Z");      // Phoenix is UTC-7
});

check("picks the Dec 17 operating flight only", () => {
  const leg = C.LEGS[3], at = T("2026-12-17T20:00:00Z");
  const list = [
    avsRecord(leg, at, { dayShift: -24 * H }),                      // yesterday's AA 2352
    avsRecord(leg, at, { codeshare: true }),                       // a codeshare listing
    { ...avsRecord(leg, at), departure: { ...avsRecord(leg, at).departure, iata: "DFW" } },
    avsRecord(leg, at, { delayMin: 30 }),
  ];
  const f = C.pickFlight(leg, list, at);
  assert.equal(f.departure_delay, 1800);
  assert.equal(C.pickFlight(leg, [avsRecord(leg, at, { dayShift: -24 * H })], at), null);
});

// ---- fake ADS-B ----
function adsb(leg, at, { lost = false, seconds = false, useLast = false, other = false } = {}) {
  const A = C.AIRPORTS[leg.from], B = C.AIRPORTS[leg.to];
  const so = T(leg.schedOut), si = T(leg.schedIn);
  const f = Math.max(0, Math.min(1, (at - so) / (si - so)));
  const g = Trip.gcPoint(A, B, f), lat = g.lat, lon = g.lon;
  const ac = [];
  if (other) ac.push({ flight: leg.icao + "  ", hex: "abc123", lat: -30, lon: 20, alt_baro: 35000, gs: 480, seen_pos: 1 });
  if (!lost && at >= so - 20 * M && at <= si + 20 * M) {
    const ground = at < so || at > si;
    const pos = { lat: ground && at > si ? B.lat : lat, lon: ground && at > si ? B.lon : lon };
    const a = { flight: leg.icao + " ", hex: "780a1b", r: "B-KQA", t: "B77W", alt_baro: ground ? "ground" : 36000, gs: ground ? 10 : 490, track: 60, seen_pos: 3 };
    if (useLast) a.lastPosition = { ...pos, seen_pos: 40 }; else Object.assign(a, pos);
    ac.push(a);
  }
  return { ac, now: seconds ? Math.floor(at / 1000) : at };
}

check("reads radar positions and skips other planes", () => {
  const leg = C.LEGS[2], at = T("2026-12-17T08:00:00Z");
  const p = C.parseAdsb(leg, adsb(leg, at, { other: true, seconds: true }), at);
  assert.ok(p && p.hex === "780a1b" && !p.ground && p.altitude_ft === 36000);
  assert.ok(Math.abs(p.tsMs - (Math.floor(at / 1000) * 1000 - 3000)) < 1000);
  const q = C.parseAdsb(leg, adsb(leg, at, { useLast: true }), at);
  assert.ok(q && Math.abs(q.tsMs - (at - 40000)) < 1);
  assert.equal(C.parseAdsb(leg, adsb(leg, at, { lost: true, other: true }), at), null);
});

// ---- whole-trip simulation ----
function makeDeps({ key = "k", lostOverOcean = false, avsDown = false } = {}) {
  const mem = new Map();
  const calls = { avs: 0, adsb: 0, adsbdb: 0, adsbTimes: {} };
  let clock = 0;
  const deps = {
    key,
    store: { get: async k => (mem.has(k) ? JSON.parse(mem.get(k)) : null), set: async (k, v) => { mem.set(k, JSON.stringify(v)); } },
    fetch: async url => {
      assert.ok(!/AVIATIONSTACK|access_key=k&.*access_key/.test(url));
      if (url.startsWith("https://api.aviationstack.com/v1/flights?")) {
        calls.avs++;
        if (avsDown) return { ok: true, json: async () => ({ error: { code: "usage_limit_reached" } }) };
        const iata = new URL(url).searchParams.get("flight_iata");
        const leg = Object.values(C.LEGS).find(l => l.iata === iata);
        return { ok: true, json: async () => ({ data: [avsRecord(leg, clock, { dayShift: -24 * H }), avsRecord(leg, clock, { delayMin: 25 }), avsRecord(leg, clock, { codeshare: true })] }) };
      }
      if (/airplanes\.live|adsb\.fi/.test(url)) {
        calls.adsb++;
        const cs = url.split("/").pop(), leg = Object.values(C.LEGS).find(l => l.icao === cs);
        (calls.adsbTimes[cs] = calls.adsbTimes[cs] || []).push(clock);
        const mid = (T(leg.schedOut) + T(leg.schedIn)) / 2;
        const lost = lostOverOcean && leg.n === 2 && Math.abs(clock - mid) < 4 * H;
        return { ok: true, json: async () => adsb(leg, clock - 25 * M, { lost }) };   // radar sees the 25-min-late flight
      }
      if (url.startsWith("https://api.adsbdb.com/")) {
        calls.adsbdb++;
        return { ok: true, json: async () => ({ response: { aircraft: { type: "777 300ER", manufacturer: "Boeing", registration: "B-KQA",
          registered_owner: "Cathay Pacific", registered_owner_country_name: "Hong Kong", url_photo_thumbnail: "https://image.example.org/thumb/1.jpg" } } }) };
      }
      throw new Error("unexpected url " + url);
    },
  };
  return { deps, calls, setClock: t => { clock = t; }, mem };
}

async function walk(sim, from, to, stepMs, onStep) {
  for (let t = from; t <= to; t += stepMs) {
    sim.setClock(t);
    for (const n of [1, 2, 3]) {
      const out = await C.legReport(String(n), t, sim.deps);
      if (onStep) onStep(n, t, out);
    }
  }
}

const sim = makeDeps();
const seen = {};
await walk(sim, T("2026-12-16T17:00:00Z"), T("2026-12-18T06:00:00Z"), M, (n, t, out) => {
  assert.equal(out.http, 200);
  if (t < T(C.LEGS[n].schedOut) - C.LEAD_MS) assert.equal(out.body.live, false);
  (seen[n] = seen[n] || []).push({ t, b: out.body });
});
check("whole trip stays inside the free Aviationstack allowance", () => {
  assert.ok(sim.calls.avs <= C.MONTHLY_CAP, "avs calls " + sim.calls.avs);
  assert.ok(sim.calls.avs >= 30, "too few status checks " + sim.calls.avs);
});
check("radar polled at most once per 90 s per flight", () => {
  for (const times of Object.values(sim.calls.adsbTimes))
    for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 90e3);
});
check("aircraft details fetched once", () => assert.equal(sim.calls.adsbdb, 1));
check("statuses move from planned to delayed to arrived", () => {
  const two = seen[2];
  const at = s => two.find(x => x.t === T(s)).b;
  assert.equal(at("2026-12-16T23:00:00Z").live, false);
  const pre = at("2026-12-17T02:00:00Z");
  assert.equal(pre.live, true); assert.equal(pre.flight.departure_delay, 1500); assert.equal(pre.position, null);
  const mid = at("2026-12-17T11:00:00Z");
  assert.ok(mid.position && mid.flight.actual_off && !mid.flight.actual_on);
  assert.ok(mid.aircraft && mid.aircraft.model === "777 300ER" && mid.aircraft.photo.startsWith("https://"));
  assert.deepEqual(mid.sources, ["Aviationstack", "airplanes.live", "adsbdb"]);
  const end = at("2026-12-18T05:00:00Z");
  assert.ok(end.flight.actual_in);
  const ctxStatus = Trip.legStatus(Trip.LEGS[1], end).text;
  assert.equal(ctxStatus, "Arrived · Delayed 25 min");
});

// Lost over the Pacific: keep the last fix, page dead-reckons from it.
const lost = makeDeps({ lostOverOcean: true });
let lostBody = null;
await walk(lost, T("2026-12-17T04:00:00Z"), T("2026-12-17T11:30:00Z"), 2 * M, (n, t, out) => { if (n === 2) lostBody = out.body; });
check("keeps the last radar fix when the plane is out of range", () => {
  assert.ok(lostBody.position, "position kept");
  assert.ok(lostBody.position.seconds_since_seen > 2 * 3600, "old fix " + lostBody.position.seconds_since_seen);
  const pr = Trip.progress(T("2026-12-17T11:30:00Z"), { 1: { live: false }, 2: lostBody, 3: { live: false } });
  assert.equal(pr.mode, "air"); assert.equal(pr.leg, 1);
  assert.ok(pr.fixAge > 2 * 3600e3);
  const fix = Trip.nearestFraction(C.AIRPORTS.HKG, C.AIRPORTS.LAX, lostBody.position.lat, lostBody.position.lon);
  assert.ok(pr.f > fix + 0.05, "plane moved on past its last fix");
});

// No key yet: radar alone still moves the plane, status says so.
const nokey = makeDeps({ key: null });
let nk = null;
await walk(nokey, T("2026-12-17T21:00:00Z"), T("2026-12-17T22:30:00Z"), 2 * M, (n, t, out) => { if (n === 3) nk = out.body; });
check("works on radar alone without the status key", () => {
  assert.equal(nokey.calls.avs, 0);
  assert.equal(nk.live, true); assert.equal(nk.status_note, "status key not set");
  assert.ok(nk.flight.actual_off && nk.position);
});

// Status source refusing (quota used up) must not break anything or retry in a loop.
const down = makeDeps({ avsDown: true });
await walk(down, T("2026-12-17T16:00:00Z"), T("2026-12-17T20:00:00Z"), M);
check("an Aviationstack error backs off", () => assert.ok(down.calls.avs <= 20, "calls " + down.calls.avs));

check("unknown leg", async () => {});
const bad = await C.legReport("9", Date.now(), makeDeps().deps);
assert.equal(bad.http, 400); checks++;

console.log(`legcore: all ${checks} checks passed (whole-trip Aviationstack requests: ${sim.calls.avs}, radar requests: ${sim.calls.adsb})`);
