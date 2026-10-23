const iso = (s) => new Date(s).toISOString();

export function formatApiTime(ms) {
  return new Date(ms).toISOString().slice(0, 19);
}

export function parseStations(json) {
  return new Map(json.stations.map((s) => [s.stationId,
    { name: s.stationName, address: s.address, lat: s.coordinates.lat, long: s.coordinates.long }]));
}

export function parsePairs(sensorsJson, stations, metricMap) {
  const active = sensorsJson.sensors.filter((s) => s.isActive && s.stationId && stations.has(s.stationId));
  // Quanti dispositivi attivi ha ogni punto: se più di uno, il nome del sensore include il modello.
  const devices = new Map();
  for (const s of active) devices.set(s.stationId, (devices.get(s.stationId) ?? 0) + 1);
  return active.flatMap((s) => {
    const point = stations.get(s.stationId).name;
    const station = devices.get(s.stationId) > 1 ? `${point}-${s.model}` : point;
    return s.metrics
      .filter((m) => metricMap[m])
      .map((m) => ({ sensorId: s.sensorId, station, widataMetric: m, metric: metricMap[m] }));
  });
}

export function parseRaw(json, { sensor, metric }) {
  const out = [];
  json.time.forEach((t, i) => {
    const value = json.data[i];
    if (Number.isFinite(value)) out.push({ sensor, metric, value, ts: iso(t) });
  });
  return out;
}

// Tollerante: data/current è un di più, una forma inattesa non deve far fallire il poll.
export function parseCurrent(json) {
  const trends = {};
  const values = {};
  const metrics = json?.metrics;
  for (const [m, v] of Object.entries(metrics && typeof metrics === 'object' ? metrics : {})) {
    trends[m] = v?.trend ?? null;
    values[m] = Number.isFinite(v?.data) ? v.data : null;
  }
  const t = json?.time === undefined || json?.time === null ? NaN : Date.parse(json.time);
  return { ts: Number.isFinite(t) ? new Date(t).toISOString() : null, trends, values };
}
