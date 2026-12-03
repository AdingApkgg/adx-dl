const boundaryPath = "/geo/country-regions-ne-5.1.2.json";

type BoundaryPolygon = readonly [
  code: string,
  west: number,
  south: number,
  east: number,
  north: number,
  rings: readonly (readonly number[])[],
];

export type CountryBoundaries = {
  format: 1;
  scale: number;
  polygons: readonly BoundaryPolygon[];
};

let boundaries: CountryBoundaries | undefined;

function validCoordinates(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
}

function containsRing(ring: readonly number[], x: number, y: number): boolean {
  let [previousX, previousY] = ring;
  if (previousX === undefined || previousY === undefined) return false;
  const firstX = previousX, firstY = previousY;
  let inside = false;
  // Each ring starts with an absolute point and delta-encodes the remaining points.
  // The closing edge is implicit.
  for (let index = 2; index <= ring.length; index += 2) {
    const nextX: number = index === ring.length ? firstX : previousX + (ring[index] ?? 0);
    const nextY: number = index === ring.length ? firstY : previousY + (ring[index + 1] ?? 0);
    if ((previousY > y) !== (nextY > y)
      && x < (nextX - previousX) * (y - previousY) / (nextY - previousY) + previousX) {
      inside = !inside;
    }
    previousX = nextX;
    previousY = nextY;
  }
  return inside;
}

export function countryCodeAt(data: CountryBoundaries, latitude: number, longitude: number): string | null {
  if (!validCoordinates(latitude, longitude)) return null;
  const x = longitude * data.scale;
  const y = latitude * data.scale;
  // Either representation of the meridian can be returned by device location providers.
  const pointsX = Math.abs(longitude) === 180 ? [x, -x] : [x];
  let match: string | null = null;
  for (const [code, west, south, east, north, [outer, ...holes]] of data.polygons) {
    if (!outer || y < south || y > north) continue;
    if (!pointsX.some(pointX => pointX >= west && pointX <= east && containsRing(outer, pointX, y)
      && !holes.some(hole => containsRing(hole, pointX, y)))) continue;
    if (match !== null && match !== code) return null;
    match = code;
  }
  return match;
}

async function loadCountryBoundaries(signal?: AbortSignal): Promise<CountryBoundaries> {
  if (boundaries) return boundaries;
  // The URL, parameters and headers never depend on the device coordinates.
  const response = await fetch(boundaryPath, { credentials: "omit", signal });
  if (!response.ok) throw new Error("Country boundaries are unavailable");
  const result = await response.json() as CountryBoundaries;
  if (result?.format !== 1 || result.scale !== 10_000 || !Array.isArray(result.polygons)) {
    throw new Error("Country boundaries have an unsupported format");
  }
  boundaries = result;
  return result;
}

export async function lookupGpsRegionCode(
  latitude: number,
  longitude: number,
  signal?: AbortSignal,
): Promise<string | null> {
  if (!validCoordinates(latitude, longitude)) return null;
  if (signal?.aborted) throw signal.reason;
  const data = await loadCountryBoundaries(signal);
  if (signal?.aborted) throw signal.reason;
  return countryCodeAt(data, latitude, longitude);
}

export async function lookupGpsRegion(
  latitude: number,
  longitude: number,
  locale: string,
  signal?: AbortSignal,
): Promise<string | null> {
  const code = await lookupGpsRegionCode(latitude, longitude, signal);
  if (code === null) return null;
  try {
    return new Intl.DisplayNames(locale, { type: "region", fallback: "none" }).of(code) ?? code;
  } catch {
    return code;
  }
}
