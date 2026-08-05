/**
 * Hurricane / Typhoon Data API
 * -----------------------------------------------------------------------
 * Wraps NOAA's National Hurricane Center (NHC) live feed and exposes a
 * clean, normalized JSON API with wind speed + pressure for every active
 * storm worldwide (Atlantic, East/Central Pacific — the basins NHC covers).
 *
 * Upstream source: https://www.nhc.noaa.gov/CurrentStorms.json
 * (Free, no API key required, updated continuously during storm season.)
 *
 * Note: NHC only covers the Atlantic and Eastern/Central Pacific.
 * Western Pacific typhoons are tracked by the Joint Typhoon Warning
 * Center (JTWC) — see the comment near JTWC_URL below for how to extend
 * this same pattern to that feed if you need true "typhoon" coverage.
 * -----------------------------------------------------------------------
 */

const express = require('express');
const app = express();

const PORT = process.env.PORT || 3000;

const NHC_URL = 'https://www.nhc.noaa.gov/CurrentStorms.json';

// JTWC doesn't publish a single clean JSON feed the way NHC does, but its
// warnings can be pulled from: https://www.metoc.navy.mil/jtwc/jtwc.html
// If you need Western Pacific typhoons specifically, that HTML page (or
// its RSS feed) is the place to extend this service — see fetchJTWC()
// stub below for where that logic would plug in.

// ---- simple in-memory cache (NHC updates roughly every few hours; no
// need to hammer their server on every request) -------------------------
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
let cache = { data: null, fetchedAt: 0 };

async function fetchCurrentStorms() {
  const now = Date.now();
  if (cache.data && now - cache.fetchedAt < CACHE_TTL_MS) {
    return cache.data;
  }

  const res = await fetch(NHC_URL, {
    headers: { 'User-Agent': 'hurricane-data-api/1.0 (contact: you@example.com)' },
  });

  if (!res.ok) {
    throw new Error(`NHC upstream returned ${res.status}`);
  }

  const json = await res.json();
  cache = { data: json, fetchedAt: now };
  return json;
}

// ---- unit conversion helpers -------------------------------------------
const knotsToMph = (kt) => kt * 1.15078;
const knotsToKmh = (kt) => kt * 1.852;
const mbToInHg = (mb) => mb * 0.0295301;

/**
 * Normalizes a raw NHC storm record into a clean shape.
 * NHC's raw fields commonly include: id, binNumber, name, classification,
 * intensity (knots), pressure (millibars), latitude, longitude,
 * movementDir, movementSpeed, lastUpdate, publicAdvisory, forecastAdvisory.
 * We defensively read whichever of these are present, since NHC has
 * occasionally tweaked field names between seasons.
 */
function normalizeStorm(raw, units) {
  const windKt = numOrNull(raw.intensity ?? raw.maxWind ?? raw.windSpeed);
  const pressureMb = numOrNull(raw.pressure ?? raw.minimumPressure);

  const wind = windKt === null ? null : {
    knots: round1(windKt),
    mph: round1(knotsToMph(windKt)),
    kmh: round1(knotsToKmh(windKt)),
  };

  const pressure = pressureMb === null ? null : {
    millibars: round1(pressureMb),
    hPa: round1(pressureMb), // numerically identical to mb
    inHg: round1(mbToInHg(pressureMb)),
  };

  return {
    id: raw.id ?? raw.binNumber ?? null,
    name: raw.name ?? 'Unknown',
    classification: raw.classification ?? raw.type ?? null, // e.g. HU, TS, TD
    basin: guessBasin(raw.id),
    position: {
      lat: numOrNull(raw.latitude),
      lon: numOrNull(raw.longitude),
    },
    windSpeed: units === 'raw' ? windKt : wind,
    pressure: units === 'raw' ? pressureMb : pressure,
    movement: {
      direction: raw.movementDir ?? null,
      speedMph: numOrNull(raw.movementSpeed),
    },
    lastUpdate: raw.lastUpdate ?? null,
    advisories: {
      public: raw.publicAdvisory?.url ?? null,
      forecast: raw.forecastAdvisory?.url ?? null,
      discussion: raw.forecastDiscussion?.url ?? null,
    },
  };
}

function guessBasin(id) {
  if (!id || typeof id !== 'string') return null;
  const code = id.slice(0, 2).toUpperCase();
  const map = { AL: 'Atlantic', EP: 'Eastern Pacific', CP: 'Central Pacific' };
  return map[code] ?? null;
}

function numOrNull(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

// -------------------------------------------------------------------------
// Routes
// -------------------------------------------------------------------------

/**
 * GET /api/storms
 * Query params:
 *   basin  - filter by "atlantic" | "eastern pacific" | "central pacific"
 *   units  - "standard" (default: knots/mb + conversions), or "raw"
 *            (bare numeric knots/mb, no nested object)
 */
app.get('/api/storms', async (req, res) => {
  try {
    const raw = await fetchCurrentStorms();
    const units = req.query.units === 'raw' ? 'raw' : 'standard';

    let storms = (raw.activeStorms ?? []).map((s) => normalizeStorm(s, units));

    if (req.query.basin) {
      const wanted = String(req.query.basin).toLowerCase();
      storms = storms.filter((s) => s.basin && s.basin.toLowerCase() === wanted);
    }

    res.json({
      source: 'NOAA National Hurricane Center',
      sourceUrl: NHC_URL,
      fetchedAt: new Date(cache.fetchedAt).toISOString(),
      count: storms.length,
      storms,
    });
  } catch (err) {
    res.status(502).json({ error: 'Failed to fetch upstream storm data', detail: err.message });
  }
});

/**
 * GET /api/storms/:id
 * Look up a single storm by its NHC id (e.g. "AL052026").
 */
app.get('/api/storms/:id', async (req, res) => {
  try {
    const raw = await fetchCurrentStorms();
    const units = req.query.units === 'raw' ? 'raw' : 'standard';

    const match = (raw.activeStorms ?? []).find(
      (s) => String(s.id ?? s.binNumber).toUpperCase() === req.params.id.toUpperCase()
    );

    if (!match) {
      return res.status(404).json({ error: `No active storm found with id ${req.params.id}` });
    }

    res.json(normalizeStorm(match, units));
  } catch (err) {
    res.status(502).json({ error: 'Failed to fetch upstream storm data', detail: err.message });
  }
});

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.get('/', (req, res) => {
  res.json({
    name: 'Hurricane / Typhoon Data API',
    endpoints: {
      'GET /api/storms': 'List all currently active storms with wind speed + pressure',
      'GET /api/storms?basin=atlantic': 'Filter by basin',
      'GET /api/storms?units=raw': 'Return bare numeric knots/millibars instead of converted object',
      'GET /api/storms/:id': 'Get a single storm by NHC id, e.g. AL052026',
    },
  });
});

app.listen(PORT, () => {
  console.log(`Hurricane API listening on http://localhost:${PORT}`);
});
