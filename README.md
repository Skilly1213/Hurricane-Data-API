# Hurricane / Typhoon Data API

A small Express API that wraps NOAA's National Hurricane Center (NHC) live
feed and returns clean, normalized JSON with **wind speed** and
**pressure** for every currently active storm.

## Setup

```bash
npm install
npm start
```

Server runs at `http://localhost:3000` by default (set `PORT` env var to change).

## Endpoints

### `GET /api/storms`
Returns all currently active storms.

Query params:
- `basin` — filter to `atlantic`, `eastern pacific`, or `central pacific`
- `units` — `standard` (default) returns wind/pressure as objects with
  multiple units; `raw` returns bare numbers (knots, millibars)

Example response:
```json
{
  "source": "NOAA National Hurricane Center",
  "sourceUrl": "https://www.nhc.noaa.gov/CurrentStorms.json",
  "fetchedAt": "2026-08-04T12:00:00.000Z",
  "count": 1,
  "storms": [
    {
      "id": "AL052026",
      "name": "Example",
      "classification": "HU",
      "basin": "Atlantic",
      "position": { "lat": 25.1, "lon": -75.3 },
      "windSpeed": { "knots": 90, "mph": 103.6, "kmh": 166.7 },
      "pressure": { "millibars": 965, "hPa": 965, "inHg": 28.5 },
      "movement": { "direction": "NW", "speedMph": 12 },
      "lastUpdate": "2026-08-04T09:00:00Z",
      "advisories": { "public": "...", "forecast": "...", "discussion": "..." }
    }
  ]
}
```

### `GET /api/storms/:id`
Look up a single storm by its NHC id (e.g. `AL052026`).

### `GET /health`
Basic health check.

## Notes

- **Data source**: NHC's `CurrentStorms.json` covers the **Atlantic** and
  **Eastern/Central Pacific** basins — this is where storms are called
  "hurricanes." It does **not** include Western Pacific typhoons.
- **Typhoons**: The Joint Typhoon Warning Center (JTWC) tracks the Western
  Pacific but doesn't publish as clean a JSON feed. To add typhoon
  coverage, add a second fetch function targeting JTWC's warnings page/RSS
  and merge its results into the same `normalizeStorm()` shape — the
  `guessBasin()` and route logic are already basin-agnostic.
- **Caching**: Responses are cached in-memory for 5 minutes to avoid
  hammering NOAA's server — the feed doesn't update much faster than that
  anyway.
- **Off-season**: When there are no active storms, `activeStorms` is an
  empty array and `/api/storms` will correctly return `"count": 0`.
- For production use, add rate limiting and consider persisting the cache
  outside process memory (Redis, etc.) if you run multiple instances.
