// Live flight data for the page. Asks this site's own helper (/api/leg), which
// gathers free data: delays and gates from Aviationstack, radar position from
// airplanes.live or adsb.fi, plane details from adsbdb. No keys live here.
// If the helper isn't there (for example, the page opened from a zip), the
// page simply keeps showing the planned times.
window.TripSource = {
  name: "free flight data",
  async fetchLeg(leg) {
    const r = await fetch("/api/leg?n=" + encodeURIComponent(leg.n), { headers: { accept: "application/json" } });
    if (!r.ok) return null;
    const j = await r.json();
    return j && j.live ? j : null;
  },
};
