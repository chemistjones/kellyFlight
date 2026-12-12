// Pure trip logic (no DOM). Loaded by index.html; also tested in Node.
(function (root) {
  "use strict";
  const AIRPORTS = {
    PEN: { code: "PEN", name: "Penang",      lat: 5.297,  lon: 100.277,  tz: "Asia/Kuala_Lumpur" },
    HKG: { code: "HKG", name: "Hong Kong",   lat: 22.308, lon: 113.918,  tz: "Asia/Hong_Kong" },
    LAX: { code: "LAX", name: "Los Angeles", lat: 33.942, lon: -118.408, tz: "America/Los_Angeles" },
    PHX: { code: "PHX", name: "Phoenix",     lat: 33.434, lon: -112.012, tz: "America/Phoenix" },
  };
  // Dec 17, 2026 trip home. Scheduled times (UTC). FlightAware's own schedule replaces these once it answers.
  const LEGS = [
    { n: 1, label: "CX 622",  from: "PEN", to: "HKG", schedOut: "2026-12-16T23:50:00Z", schedIn: "2026-12-17T03:45:00Z" },
    { n: 2, label: "CX 884",  from: "HKG", to: "LAX", schedOut: "2026-12-17T04:40:00Z", schedIn: "2026-12-17T17:20:00Z" },
    { n: 3, label: "AA 2352", from: "LAX", to: "PHX", schedOut: "2026-12-17T21:13:00Z", schedIn: "2026-12-17T22:46:00Z" },
  ];
  const LEAD_MS = 5 * 3600e3;
  const t = s => (s ? Date.parse(s) : NaN);
  const ok = x => Number.isFinite(x);
  const first = (...xs) => { for (const x of xs) if (ok(x)) return x; return NaN; };

  function windowOpensAt(leg) { return t(leg.schedOut) - LEAD_MS; }
  function liveFlight(d) { return d && d.live && d.flight ? d.flight : null; }

  // Best-known times for a leg. src: "live" or "schedule".
  function legTimes(leg, d) {
    const f = liveFlight(d);
    const sOut = first(f && t(f.scheduled_out), t(leg.schedOut));
    const sIn = first(f && t(f.scheduled_in), t(leg.schedIn));
    if (!f) return { live: false, sOut, sIn, dep: sOut, arr: sIn, depKind: "sched", arrKind: "sched" };
    const actOut = t(f.actual_out), actOff = t(f.actual_off), actOn = t(f.actual_on), actIn = t(f.actual_in);
    const dep = first(actOut, actOff, t(f.estimated_out), t(f.estimated_off), sOut);
    const arr = first(actIn, actOn, t(f.estimated_in), t(f.estimated_on), sIn);
    return {
      live: true, sOut, sIn, dep, arr,
      depKind: ok(actOut) || ok(actOff) ? "actual" : "est",
      arrKind: ok(actIn) || ok(actOn) ? "actual" : "est",
      off: first(actOff, actOut, t(f.estimated_off), dep),
      on: first(actOn, actIn, t(f.estimated_on), arr),
      airborne: ok(actOff) && !ok(actOn) && !f.cancelled,
      landed: ok(actOn) || ok(actIn),
      atGate: ok(actIn),
      leftGate: ok(actOut) || ok(actOff),
      cancelled: !!f.cancelled, diverted: !!f.diverted,
    };
  }

  function mins(sec) { return Math.round(Math.abs(sec) / 60); }
  // Status words for a leg; "On time" until live data says otherwise.
  function legStatus(leg, d) {
    const f = liveFlight(d);
    if (!f) return { text: "On time", tone: "ok" };
    const tm = legTimes(leg, d);
    if (tm.cancelled) return { text: "Cancelled", tone: "bad" };
    if (tm.diverted) return { text: "Diverted", tone: "bad" };
    const useArr = tm.leftGate;
    const delay = useArr ? first(f.arrival_delay, f.departure_delay) : first(f.departure_delay, f.arrival_delay);
    let timing = "On time", tone = "ok";
    if (ok(delay) && delay >= 15 * 60) { timing = `Delayed ${mins(delay)} min`; tone = "warn"; }
    else if (ok(delay) && delay <= -10 * 60) { timing = `${mins(delay)} min early`; }
    let stage = "";
    if (tm.atGate) stage = "Arrived";
    else if (tm.landed) stage = "Landed";
    else if (tm.airborne) stage = "In the air";
    else if (tm.leftGate) stage = "Left the gate";
    return { text: stage ? `${stage} · ${timing}` : timing, tone };
  }

  // ---------- geometry ----------
  const R = Math.PI / 180;
  function toVec(lat, lon) { return [Math.cos(lat * R) * Math.cos(lon * R), Math.cos(lat * R) * Math.sin(lon * R), Math.sin(lat * R)]; }
  function gcPoint(a, b, f) {
    const A = toVec(a.lat, a.lon), B = toVec(b.lat, b.lon);
    const dot = Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2]));
    const w = Math.acos(dot);
    if (w < 1e-9) return { lat: a.lat, lon: a.lon };
    const s1 = Math.sin((1 - f) * w) / Math.sin(w), s2 = Math.sin(f * w) / Math.sin(w);
    const v = [s1 * A[0] + s2 * B[0], s1 * A[1] + s2 * B[1], s1 * A[2] + s2 * B[2]];
    return { lat: Math.atan2(v[2], Math.hypot(v[0], v[1])) / R, lon: Math.atan2(v[1], v[0]) / R };
  }
  // Map projection (Pacific-centred Mercator) — must match the land drawing.
  const MAP = { lon0: 90, lat1: 60, K: 353.677651315323, W: 1000, H: 502.9 };
  function my(lat) { return Math.log(Math.tan(Math.PI / 4 + (lat * R) / 2)); }
  function project(lat, lon) {
    let L = lon; while (L < MAP.lon0 - 60) L += 360; while (L > MAP.lon0 + 300) L -= 360;
    return { x: (L - MAP.lon0) * R * MAP.K, y: (my(MAP.lat1) - my(lat)) * MAP.K };
  }
  function gcPath(a, b, f0, f1, steps) {
    const pts = [];
    const n = Math.max(2, steps || 96);
    for (let i = 0; i <= n; i++) { const p = gcPoint(a, b, f0 + (f1 - f0) * i / n); pts.push(project(p.lat, p.lon)); }
    return pts;
  }
  function nearestFraction(a, b, lat, lon) {
    const P = toVec(lat, lon); let best = 0, bd = Infinity;
    for (let i = 0; i <= 400; i++) {
      const q = gcPoint(a, b, i / 400), Q = toVec(q.lat, q.lon);
      const d = (P[0] - Q[0]) ** 2 + (P[1] - Q[1]) ** 2 + (P[2] - Q[2]) ** 2;
      if (d < bd) { bd = d; best = i / 400; }
    }
    return best;
  }
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // Where is the plane? Returns { leg (index), mode: 'ground'|'air'|'home', f, solidUpTo: [per-leg fraction drawn solid red] }
  function progress(now, data) {
    const solid = LEGS.map(() => 0);
    for (let i = 0; i < LEGS.length; i++) {
      const leg = LEGS[i], d = data[leg.n], tm = legTimes(leg, d);
      const a = AIRPORTS[leg.from], b = AIRPORTS[leg.to];
      if (tm.live) {
        if (tm.landed) { solid[i] = 1; continue; }
        if (tm.cancelled) return { leg: i, mode: "ground", f: 0, solid, live: true };
        if (tm.airborne) {
          const span = tm.on - tm.off;
          let f = span > 0 ? (now - tm.off) / span : 0.5;
          const p = d.position;
          let fixAge = null;
          if (p && ok(p.lat) && ok(p.lon)) {
            const pt = Date.parse(p.ts) || now;
            fixAge = Math.max(0, now - pt);
            const f0 = nearestFraction(a, b, p.lat, p.lon);
            const rest = tm.on - pt;
            f = rest > 0 ? f0 + (1 - f0) * clamp((now - pt) / rest, 0, 1) : f0;
          }
          f = clamp(f, 0.01, 0.985);
          solid[i] = f;
          return { leg: i, mode: "air", f, solid, live: true, fixAge };
        }
        return { leg: i, mode: "ground", f: 0, solid, live: true };
      }
      // No live data for this leg: follow the timetable, line stays dotted.
      if (now >= tm.arr) continue;
      if (now < tm.dep) return { leg: i, mode: "ground", f: 0, solid, live: false };
      return { leg: i, mode: "air", f: clamp((now - tm.dep) / (tm.arr - tm.dep), 0.01, 0.985), solid, live: false };
    }
    return { leg: LEGS.length - 1, mode: "home", f: 1, solid, live: !!liveFlight(data[3]) };
  }

  // When the countdown should end: AA 2352 at the Phoenix gate.
  function homeAt(data) {
    return legTimes(LEGS[2], data[3]).arr;
  }

  function fmt(ms, tz, opts) {
    return new Intl.DateTimeFormat("en-US", Object.assign({ timeZone: tz }, opts)).format(new Date(ms));
  }
  function timeStr(ms, tz) { return fmt(ms, tz, { hour: "numeric", minute: "2-digit" }); }
  function dayStr(ms, tz) { return fmt(ms, tz, { weekday: "short", month: "short", day: "numeric" }); }
  function tzName(ms, tz) {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).formatToParts(new Date(ms));
    const z = p.find(x => x.type === "timeZoneName"); return z ? z.value : "";
  }

  root.Trip = { AIRPORTS, LEGS, LEAD_MS, MAP, windowOpensAt, legTimes, legStatus, gcPoint, gcPath, project, nearestFraction, progress, homeAt, timeStr, dayStr, tzName, liveFlight };
})(typeof window !== "undefined" ? window : globalThis);
