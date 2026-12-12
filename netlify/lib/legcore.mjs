// Server-side flight lookup for the "Home to Kelly" page. Pure logic: the
// Netlify function in ../functions/leg.mjs supplies fetch, a key-value store
// and the Aviationstack key. Everything here is free-tier only.
//
// Sources
//   Status (delays, gates, times): Aviationstack free plan, 100 requests a
//     month, key in the Netlify env var AVIATIONSTACK_KEY (never in this repo).
//   Position: airplanes.live, then adsb.fi as a fallback (both free, no key,
//     1 request a second, personal non-commercial use; adsb.fi asks for a
//     credit and a link, which the page shows).
//   Aircraft details and photo: adsbdb.com (free, no key).

export const LEAD_MS = 5 * 3600e3;          // start looking 5 hours before each leg
export const MONTHLY_CAP = 90;              // stay under Aviationstack's 100 free requests
const MIN = 60e3, HOUR = 3600e3;

export const AIRPORTS = {
  PEN: { lat: 5.297, lon: 100.277, tz: "Asia/Kuala_Lumpur" },
  HKG: { lat: 22.308, lon: 113.918, tz: "Asia/Hong_Kong" },
  LAX: { lat: 33.942, lon: -118.408, tz: "America/Los_Angeles" },
  PHX: { lat: 33.434, lon: -112.012, tz: "America/Phoenix" },
};
// Must match LEGS in site/trip.js (a test checks this).
export const LEGS = {
  1: { n: 1, iata: "CX622", icao: "CPA622", from: "PEN", to: "HKG", schedOut: "2026-12-16T23:50:00Z", schedIn: "2026-12-17T03:45:00Z" },
  2: { n: 2, iata: "CX884", icao: "CPA884", from: "HKG", to: "LAX", schedOut: "2026-12-17T04:40:00Z", schedIn: "2026-12-17T17:20:00Z" },
  3: { n: 3, iata: "AA2352", icao: "AAL2352", from: "LAX", to: "PHX", schedOut: "2026-12-17T21:13:00Z", schedIn: "2026-12-17T22:46:00Z" },
};

const ms = s => (s ? Date.parse(s) : NaN);
const ok = x => Number.isFinite(x);
const iso = x => (ok(x) ? new Date(x).toISOString() : null);
const num = x => (typeof x === "number" && ok(x) ? x : null);
const str = (x, max = 60) => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);

// Offset of a time zone from UTC at a moment, in ms (e.g. +8h for Penang).
export function tzOffset(tz, at) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(at)).map(x => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(at / 1000) * 1000;
}

// ---------- geometry ----------
const R = Math.PI / 180, EARTH_KM = 6371;
const vec = (lat, lon) => [Math.cos(lat * R) * Math.cos(lon * R), Math.cos(lat * R) * Math.sin(lon * R), Math.sin(lat * R)];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export function distKm(a, b) {
  return Math.acos(Math.max(-1, Math.min(1, dot(vec(a.lat, a.lon), vec(b.lat, b.lon))))) * EARTH_KM;
}
// Distance (km) from a point to the great-circle segment between two airports.
export function offRouteKm(leg, p) {
  const A = AIRPORTS[leg.from], B = AIRPORTS[leg.to];
  const a = vec(A.lat, A.lon), b = vec(B.lat, B.lon), x = vec(p.lat, p.lon);
  let n = cross(a, b); const len = Math.hypot(...n); n = n.map(v => v / len);
  const toPlane = Math.asin(Math.max(-1, Math.min(1, dot(x, n))));
  const proj = x.map((v, i) => v - Math.sin(toPlane) * n[i]);
  // inside the segment if the projection lies between A and B
  const inside = dot(cross(a, proj), n) >= 0 && dot(cross(proj, b), n) >= 0;
  return inside ? Math.abs(toPlane) * EARTH_KM : Math.min(distKm(p, A), distKm(p, B));
}

// ---------- Aviationstack status ----------
// Aviationstack's times carry "+00:00"; some reports say they are really
// airport-local times. Rather than trust either, compare each side's
// scheduled time with the schedule we know and undo a local-time offset if
// that is what lines them up.
function sideShift(rawSched, knownMs, tz) {
  const diff = ms(rawSched) - knownMs;
  if (!ok(diff)) return 0;
  const off = tzOffset(tz, knownMs);
  return Math.abs(diff - off) < Math.abs(diff) && Math.abs(diff - off) <= 3 * HOUR ? off : 0;
}

export function mapAviationstack(leg, rec, nowMs) {
  const d = rec.departure || {}, a = rec.arrival || {};
  const sd = sideShift(d.scheduled, ms(leg.schedOut), AIRPORTS[leg.from].tz);
  const sa = sideShift(a.scheduled, ms(leg.schedIn), AIRPORTS[leg.to].tz);
  const D = s => (ok(ms(s)) ? ms(s) - sd : NaN), A = s => (ok(ms(s)) ? ms(s) - sa : NaN);
  const status = str(rec.flight_status, 20) || "unknown";
  const f = {
    status,
    scheduled_out: iso(D(d.scheduled)), estimated_out: iso(D(d.estimated)), actual_out: iso(D(d.actual)),
    estimated_off: iso(D(d.estimated_runway)), actual_off: iso(D(d.actual_runway)),
    scheduled_in: iso(A(a.scheduled)), estimated_in: iso(A(a.estimated)), actual_in: iso(A(a.actual)),
    estimated_on: iso(A(a.estimated_runway)), actual_on: iso(A(a.actual_runway)),
    departure_delay: num(d.delay) !== null ? d.delay * 60 : null,
    arrival_delay: num(a.delay) !== null ? a.delay * 60 : null,
    terminal_origin: str(d.terminal, 10), gate_origin: str(d.gate, 10),
    terminal_destination: str(a.terminal, 10), gate_destination: str(a.gate, 10),
    baggage_claim: str(a.baggage, 10),
    aircraft_registration: str(rec.aircraft && rec.aircraft.registration, 12),
    aircraft_type: str(rec.aircraft && rec.aircraft.iata, 8),
    hex: str(rec.aircraft && rec.aircraft.icao24, 8),
    cancelled: status === "cancelled",
    diverted: status === "diverted",
  };
  if (f.arrival_delay === null && f.estimated_in && f.scheduled_in)
    f.arrival_delay = Math.round((ms(f.estimated_in) - ms(f.scheduled_in)) / 1000);
  // Fill the stage the status word implies when the matching time is missing.
  if (status === "active" && !f.actual_off)
    f.actual_off = iso(Math.min(nowMs, ok(ms(f.actual_out)) ? ms(f.actual_out) + 15 * MIN : ok(ms(f.estimated_out)) ? ms(f.estimated_out) : nowMs));
  if (status === "landed" && !f.actual_on)
    f.actual_on = f.actual_in || iso(Math.min(nowMs, ok(ms(f.estimated_in)) ? ms(f.estimated_in) : nowMs));
  return f;
}

// Pick this trip's instance out of whatever the free endpoint returns.
export function pickFlight(leg, list, nowMs) {
  let best = null, bestGap = Infinity;
  for (const rec of Array.isArray(list) ? list : []) {
    if (!rec || !rec.departure || !rec.arrival) continue;
    if (rec.departure.iata !== leg.from || rec.arrival.iata !== leg.to) continue;
    if (rec.flight && rec.flight.codeshared) continue;      // the operating flight only
    const f = mapAviationstack(leg, rec, nowMs);
    const gap = Math.abs(ms(f.scheduled_out) - ms(leg.schedOut));
    if (ok(gap) && gap <= 12 * HOUR && gap < bestGap) { best = f; bestGap = gap; }
  }
  return best;
}

const depOf = (leg, f) => { const x = f && (ms(f.actual_out) || ms(f.estimated_out) || ms(f.scheduled_out)); return ok(x) ? x : ms(leg.schedOut); };
const arrOf = (leg, f) => { const x = f && (ms(f.actual_in) || ms(f.estimated_in) || ms(f.scheduled_in)); return ok(x) ? x : ms(leg.schedIn); };

// How long a status answer stays good. Tuned so the whole trip uses about
// 75 of the 100 free requests (a test walks the trip minute by minute).
export function statusTtl(leg, f, nowMs) {
  if (f && (f.cancelled || f.actual_in)) return Infinity;
  if (f && f.actual_on) return nowMs > ms(f.actual_on) + 90 * MIN ? Infinity : 15 * MIN;   // landed: wait for the gate time
  const dep = depOf(leg, f), arr = arrOf(leg, f);
  if (nowMs < dep - 2 * HOUR) return 60 * MIN;
  if (nowMs < dep + 45 * MIN) return 15 * MIN;
  if (nowMs < arr - 75 * MIN) return 60 * MIN;
  return 15 * MIN;
}

// Errors that won't fix themselves in minutes (quota used up, bad key, plan limits): back off for hours.
const HARD_ERRORS = /limit|access|key|restricted|subscription|inactive/i;

async function getStatus(leg, nowMs, deps) {
  const key = `status-${leg.n}`;
  const rec = await deps.store.get(key);
  if (rec && nowMs - rec.at < (HARD_ERRORS.test(rec.error || "") ? 6 * HOUR : statusTtl(leg, rec.flight, nowMs))) return rec;
  if (!deps.key) return rec;
  const month = new Date(nowMs).toISOString().slice(0, 7);
  const usage = (await deps.store.get(`usage-${month}`)) || { count: 0 };
  if (usage.count >= MONTHLY_CAP) return rec;
  usage.count += 1;
  await deps.store.set(`usage-${month}`, usage);
  const next = { at: nowMs, flight: rec ? rec.flight : null, error: null };
  try {
    const url = "https://api.aviationstack.com/v1/flights?access_key=" + encodeURIComponent(deps.key) + "&flight_iata=" + leg.iata;
    const r = await deps.fetch(url, { headers: { accept: "application/json" } });
    const j = await r.json();
    if (j && j.error) next.error = str(j.error.code || j.error.type || "error", 40);
    else { const f = pickFlight(leg, j && j.data, nowMs); if (f) next.flight = f; else next.error = "flight not listed yet"; }
  } catch (e) {
    next.error = "status source unreachable";
  }
  await deps.store.set(key, next);
  return next;
}

// ---------- ADS-B position ----------
const POS_TTL = 90e3;
export function parseAdsb(leg, j, nowMs) {
  const list = j && (Array.isArray(j.ac) ? j.ac : Array.isArray(j.aircraft) ? j.aircraft : []);
  let now = num(j && j.now); if (now === null) now = nowMs; else if (now < 1e12) now *= 1000;
  let best = null;
  for (const ac of list || []) {
    const cs = str(ac && ac.flight, 10);
    if (!cs || cs.replace(/\s+/g, "") !== leg.icao) continue;
    let lat = num(ac.lat), lon = num(ac.lon), age = num(ac.seen_pos);
    if ((lat === null || lon === null) && ac.lastPosition) {
      lat = num(ac.lastPosition.lat); lon = num(ac.lastPosition.lon); age = num(ac.lastPosition.seen_pos);
    }
    if (lat === null || lon === null) continue;
    const p = { lat, lon };
    if (offRouteKm(leg, p) > 700) continue;                 // someone else's flight
    const ts = now - (age === null ? 0 : age * 1000);
    if (best && ts <= best.tsMs) continue;
    const ground = ac.alt_baro === "ground";
    best = {
      tsMs: ts, lat, lon, ground,
      altitude_ft: ground ? 0 : num(ac.alt_baro) ?? num(ac.alt_geom),
      groundspeed_kt: num(ac.gs), heading: num(ac.track), climb_fpm: num(ac.baro_rate),
      squawk: str(ac.squawk, 4), hex: str(ac.hex, 8) && ac.hex.replace(/^~/, "").toLowerCase(),
      registration: str(ac.r, 12), type: str(ac.t, 8),
    };
  }
  return best;
}

const POS_SOURCES = [
  { name: "airplanes.live", url: cs => "https://api.airplanes.live/v2/callsign/" + cs },
  { name: "adsb.fi", url: cs => "https://opendata.adsb.fi/api/v2/callsign/" + cs },
];

async function getPosition(leg, statusFlight, nowMs, deps) {
  const key = `pos-${leg.n}`;
  const rec = (await deps.store.get(key)) || { at: 0, fix: null, firstAir: null, landedAt: null };
  const dep = depOf(leg, statusFlight);
  const done = rec.landedAt || (statusFlight && (statusFlight.actual_in || statusFlight.cancelled));
  if (done || nowMs < dep - 30 * MIN || nowMs > arrOf(leg, statusFlight) + 6 * HOUR) return rec;
  if (nowMs - rec.at < POS_TTL) return rec;
  rec.at = nowMs;
  for (const src of POS_SOURCES) {
    try {
      const r = await deps.fetch(src.url(leg.icao), { headers: { accept: "application/json" } });
      if (!r.ok) continue;
      const fix = parseAdsb(leg, await r.json(), nowMs);
      if (fix && fix.tsMs > ms(leg.schedOut) - 2 * HOUR && (!rec.fix || fix.tsMs >= rec.fix.tsMs)) {
        fix.source = src.name;
        rec.fix = fix;
        const airborne = !fix.ground && (fix.altitude_ft ?? 0) > 500 && (fix.groundspeed_kt ?? 0) > 80;
        if (airborne && !rec.firstAir) rec.firstAir = fix.tsMs;
        const nearDest = distKm(fix, AIRPORTS[leg.to]) < 40;
        if (rec.firstAir && nearDest && (fix.ground || ((fix.altitude_ft ?? 9e9) < 300 && (fix.groundspeed_kt ?? 999) < 60)))
          rec.landedAt = fix.tsMs;
      }
      break;                                                  // the source answered; no need for the fallback
    } catch (e) { /* try the next source */ }
  }
  await deps.store.set(key, rec);
  return rec;
}

// ---------- aircraft details ----------
async function getAircraft(hex, deps) {
  if (!hex || !/^[0-9a-f]{6}$/.test(hex)) return null;
  const key = `aircraft-${hex}`;
  const cached = await deps.store.get(key);
  if (cached) return cached.aircraft;
  let aircraft = null;
  try {
    const r = await deps.fetch("https://api.adsbdb.com/v0/aircraft/" + hex, { headers: { accept: "application/json" } });
    const j = await r.json();
    const a = j && j.response && j.response.aircraft;
    if (a && typeof a === "object") {
      const photo = str(a.url_photo_thumbnail, 300);
      aircraft = {
        registration: str(a.registration, 12), model: str(a.type, 60), manufacturer: str(a.manufacturer, 60),
        owner: str(a.registered_owner, 80), country: str(a.registered_owner_country_name, 40),
        photo: photo && /^https:\/\/[\w.-]+\/[\w./%-]+$/.test(photo) ? photo : null,
      };
    }
  } catch (e) { return null; }                              // try again next time
  await deps.store.set(key, { at: Date.now(), aircraft });
  return aircraft;
}

// ---------- one leg ----------
export async function legReport(n, nowMs, deps) {
  const leg = LEGS[n];
  if (!leg) return { http: 400, body: { error: "unknown leg" }, cacheSec: 3600 };
  const opens = ms(leg.schedOut) - LEAD_MS;
  if (nowMs < opens)
    return { http: 200, body: { live: false, opens_at: iso(opens) }, cacheSec: Math.max(60, Math.min(3600, Math.floor((opens - nowMs) / 1000))) };

  const st = await getStatus(leg, nowMs, deps);
  let flight = st && st.flight ? { ...st.flight } : null;
  const pos = await getPosition(leg, flight, nowMs, deps);

  // Radar fills gaps the status source hasn't caught up with.
  if (pos.firstAir) {
    if (!flight) flight = { status: "seen on radar", scheduled_out: leg.schedOut, scheduled_in: leg.schedIn, note: "no delay information (status key not set)" };
    if (!flight.actual_off) flight.actual_off = iso(pos.firstAir);
    if (pos.landedAt && !flight.actual_on) flight.actual_on = iso(pos.landedAt);
  }
  const airborne = flight && flight.actual_off && !flight.actual_on;
  const fix = pos.fix;
  const position = airborne && fix ? {
    lat: fix.lat, lon: fix.lon, ts: iso(fix.tsMs), seconds_since_seen: Math.max(0, Math.round((nowMs - fix.tsMs) / 1000)),
    altitude_ft: fix.altitude_ft, groundspeed_kt: fix.groundspeed_kt, heading: fix.heading, climb_fpm: fix.climb_fpm,
    squawk: fix.squawk, source: fix.source,
  } : null;
  const hex = (fix && fix.hex) || (flight && flight.hex) || null;
  const aircraft = flight && (flight.actual_out || flight.actual_off) ? await getAircraft(hex, deps) : null;

  const sources = [];
  if (st && st.flight) sources.push("Aviationstack");
  if (fix) sources.push(fix.source);
  if (aircraft) sources.push("adsbdb");
  const body = {
    live: !!flight, flight, position, aircraft, sources,
    status_checked_at: st ? iso(st.at) : null, status_note: st && st.error ? st.error : (deps.key ? null : "status key not set"),
  };
  const cacheSec = airborne ? 60 : flight && flight.actual_in ? 900 : 120;
  return { http: 200, body, cacheSec };
}
