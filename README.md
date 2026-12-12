# Home to Kelly

A heart that counts down to Chad landing in Phoenix on Thursday, Dec 17, 2026,
with a flight box and an old-map view of the trip home
(Penang → Hong Kong → Los Angeles → Phoenix).

- `site/`: the page (plain HTML and JavaScript, published as is).
- `netlify/functions/leg.mjs`: a small helper at `/api/leg?n=1|2|3` that
  gathers free live data for one flight, starting 5 hours before it leaves.
- `netlify/lib/legcore.mjs`: the helper's logic (tested in `test/`).
- `build/`: the page template and the land outline used to make `site/index.html`.

## Free data sources

| What | Where from | Limit |
|---|---|---|
| Delays, gates, bag belt | [Aviationstack](https://aviationstack.com/) free plan | 100 requests a month; the helper stops at 90 and the whole trip needs about 75 |
| Where the plane is | [airplanes.live](https://airplanes.live/), then [adsb.fi](https://adsb.fi/) | free, no key, personal use |
| Plane details and photo | [adsbdb](https://www.adsbdb.com/) | free, no key |

Over the ocean, radar loses the plane; the page keeps it moving along the
route from the last place it was seen, and says how long ago that was.

## The key

The Aviationstack key is **never** in this repository. It goes in the Netlify
project's environment variables as `AVIATIONSTACK_KEY` (scope: Functions,
marked secret). Without it, the page still works: planned times, plus the
plane's radar position once it takes off.

## Tests

```
npm test
```

## Deploying

Netlify builds `main` on every push. On the free plan a private repo may have
only one Git contributor, so a commit by anyone Netlify doesn't recognize
fails with "unrecognized Git contributor". This repository is public for that
reason, which is safe because it holds no keys or secrets.

## Trip photos

Put photos in the `trip-photos/` folder (JPG, PNG or WebP). On each deploy, Netlify makes a
copy of each one for phones in `site/photos/`: turned upright, at most 1600 px on its long side,
and with all metadata (location, camera, times) removed. The page shows them as a stack on the map
once the flight home has taken off; the demo address shows the stack too.

Captions are optional: add `trip-photos/captions.txt` with one line per photo, like
`IMG_20261207_123456.jpg: Char kway teow on Gurney Drive`.

The originals in `trip-photos/` stay in this public repo as they were uploaded, including any
location data the phone saved. Upload them all in one commit so they cost one deploy.
