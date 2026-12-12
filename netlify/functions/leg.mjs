// GET /api/leg?n=1|2|3 : live status and position for one leg of the trip.
import { getStore } from "@netlify/blobs";
import { legReport } from "../lib/legcore.mjs";

export default async (req) => {
  const n = new URL(req.url).searchParams.get("n");
  let out;
  try {
    const blobs = getStore({ name: "home-to-kelly", consistency: "strong" });
    const store = {
      get: key => blobs.get(key, { type: "json" }),
      set: (key, value) => blobs.setJSON(key, value),
    };
    out = await legReport(n, Date.now(), { fetch, store, key: Netlify.env.get("AVIATIONSTACK_KEY") || null });
  } catch (e) {
    out = { http: 200, body: { live: false, error: "lookup failed" }, cacheSec: 60 };
  }
  return new Response(JSON.stringify(out.body), {
    status: out.http,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, max-age=0, must-revalidate",
      "netlify-cdn-cache-control": `public, durable, s-maxage=${out.cacheSec}`,
    },
  });
};

export const config = { path: "/api/leg" };
