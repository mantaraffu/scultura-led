const iso = (s) => new Date(s).toISOString();

export function formatApiTime(ms) {
  return new Date(ms).toISOString().slice(0, 19);
}

export function parseStations(json) {
  return new Map(json.stations.map((s) => [s.stationId,
    { name: s.stationName, address: s.address, lat: s.coordinates.lat, long: s.coordinates.long }]));
}

export function parsePairs(sensorsJson, stations, metricMap) {
  return sensorsJson.sensors
    .filter((s) => s.isActive && s.stationId && stations.has(s.stationId))
    .flatMap((s) => s.metrics
      .filter((m) => metricMap[m])
      .map((m) => ({ sensorId: s.sensorId, station: stations.get(s.stationId).name, widataMetric: m, metric: metricMap[m] })));
}

export function parseRaw(json, { sensor, metric }) {
  const out = [];
  json.time.forEach((t, i) => {
    const value = json.data[i];
    if (Number.isFinite(value)) out.push({ sensor, metric, value, ts: iso(t) });
  });
  return out;
}

export function parseCurrent(json) {
  const trends = {};
  const values = {};
  for (const [m, v] of Object.entries(json.metrics)) {
    trends[m] = v.trend ?? null;
    values[m] = Number.isFinite(v.data) ? v.data : null;
  }
  return { ts: iso(json.time), trends, values };
}
