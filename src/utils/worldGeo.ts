import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import countries50m from 'world-atlas/countries-50m.json';

export interface GeoRing {
  coords: Array<[number, number]>; // [lon, lat]
}

export interface WorldVectorData {
  resolution: '50m' | '10m';
  landPolygons: GeoRing[];
}

let cached50m: WorldVectorData | null = null;
let cached10m: WorldVectorData | null = null;
let loading10mPromise: Promise<WorldVectorData> | null = null;

function parseCountriesTopology(topologyInput: unknown, resolution: '50m' | '10m'): WorldVectorData {
  const topology = topologyInput as Topology<{
    countries: GeometryCollection;
  }>;

  const geo = feature(topology, topology.objects.countries);
  const landPolygons: GeoRing[] = [];

  for (const feat of geo.features) {
    const geom = feat.geometry;
    if (!geom) continue;
    if (geom.type === 'Polygon') {
      for (const ring of geom.coordinates) {
        landPolygons.push({
          coords: ring.map(([lon, lat]) => [lon, lat]),
        });
      }
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        for (const ring of poly) {
          landPolygons.push({
            coords: ring.map(([lon, lat]) => [lon, lat]),
          });
        }
      }
    }
  }

  return { resolution, landPolygons };
}

export function getWorldVectorData(): WorldVectorData {
  if (cached50m) return cached50m;
  cached50m = parseCountriesTopology(countries50m, '50m');
  return cached50m;
}

export function getCached10mWorldData(): WorldVectorData | null {
  return cached10m;
}

export async function fetchHighRes10mWorldData(): Promise<WorldVectorData> {
  if (cached10m) return cached10m;
  if (loading10mPromise) return loading10mPromise;

  loading10mPromise = fetch('/api/geo/highres')
    .then((r) => {
      if (!r.ok) throw new Error('10m vector unavailable');
      return r.json();
    })
    .then((json) => {
      cached10m = parseCountriesTopology(json, '10m');
      return cached10m;
    })
    .catch(() => getWorldVectorData());

  return loading10mPromise;
}

const URBAN_LIGHT_HUBS: Array<[number, number, number]> = [
  [51.51, -0.13, 3.2], [48.85, 2.35, 3.0], [50.11, 8.68, 2.6], [52.52, 13.4, 2.4],
  [40.42, -3.7, 2.2], [41.9, 12.5, 2.2], [55.75, 37.62, 3.2], [41.01, 28.98, 2.6],
  [40.71, -74.01, 3.6], [41.88, -87.63, 2.8], [34.05, -118.24, 3.3], [37.77, -122.42, 2.5],
  [29.76, -95.37, 2.7], [43.65, -79.38, 2.5], [19.43, -99.13, 2.8], [-23.55, -46.63, 3.0],
  [-34.6, -58.38, 2.4], [30.04, 31.24, 2.9], [25.2, 55.27, 2.7], [24.71, 46.67, 2.3],
  [19.08, 72.88, 3.1], [28.61, 77.21, 3.2], [1.35, 103.82, 2.8], [13.75, 100.5, 2.6],
  [31.23, 121.47, 3.5], [39.9, 116.4, 3.3], [22.32, 114.17, 3.0], [37.57, 126.98, 3.1],
  [35.68, 139.77, 3.8], [34.69, 135.5, 2.8], [-33.87, 151.21, 2.4], [-26.2, 28.05, 2.2],
];

export function createBaseEarthCanvas(width = 4096, height = 2048): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const world = getWorldVectorData();

  // Pitch-black stealth ocean gradient
  const oceanGrad = ctx.createLinearGradient(0, 0, 0, height);
  oceanGrad.addColorStop(0, '#020406');
  oceanGrad.addColorStop(0.5, '#04080D');
  oceanGrad.addColorStop(1, '#020305');
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle night-vision emerald graticule every 15 degrees
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.075)';
  ctx.lineWidth = Math.max(1, width / 2048);
  for (let lon = -180; lon <= 180; lon += 15) {
    const x = ((lon + 180) / 360) * width;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    const y = ((90 - lat) / 180) * height;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Equator reference line
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.16)';
  ctx.beginPath();
  ctx.moveTo(0, height / 2);
  ctx.lineTo(width, height / 2);
  ctx.stroke();

  // 50m Landmasses & crisp coastal boundaries
  ctx.fillStyle = '#0A100D';
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.36)';
  ctx.lineWidth = Math.max(1, width / 2200);

  for (const ring of world.landPolygons) {
    if (ring.coords.length < 3) continue;
    ctx.beginPath();
    for (let i = 0; i < ring.coords.length; i++) {
      const [lon, lat] = ring.coords[i];
      const x = ((lon + 180) / 360) * width;
      const y = ((90 - lat) / 180) * height;
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        const prevLon = ring.coords[i - 1][0];
        if (Math.abs(lon - prevLon) > 180) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Subtle amber urban night-light clusters on 4K texture
  for (const [lat, lon, strength] of URBAN_LIGHT_HUBS) {
    const x = ((lon + 180) / 360) * width;
    const y = ((90 - lat) / 180) * height;
    const r = strength * (width / 700);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(245, 158, 11, 0.34)');
    g.addColorStop(0.45, 'rgba(245, 158, 11, 0.10)');
    g.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvas;
}
