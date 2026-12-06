/**
 * Coordinates for the cities the region map can place: every city in CITY_STATE plus the
 * office cities. [longitude, latitude]. Lookup is case-insensitive and ignores a trailing
 * " Office" or ", ST" so office names ("Los Angeles Office") and record cities both resolve.
 */
import { normalizeCityName, resolveState } from './usStates'

export interface CityGeo {
  name: string
  state: string
  lonLat: [number, number]
}

const C = (name: string, state: string, lon: number, lat: number): CityGeo => ({ name, state, lonLat: [lon, lat] })

export const CITY_GEO: CityGeo[] = [
  // California
  C('Los Angeles', 'CA', -118.24, 34.05), C('San Francisco', 'CA', -122.42, 37.77), C('San Diego', 'CA', -117.16, 32.72),
  C('San Jose', 'CA', -121.89, 37.34), C('Sacramento', 'CA', -121.49, 38.58), C('Oakland', 'CA', -122.27, 37.80),
  C('Fresno', 'CA', -119.79, 36.74), C('Long Beach', 'CA', -118.19, 33.77), C('Irvine', 'CA', -117.83, 33.68),
  C('Riverside', 'CA', -117.40, 33.95), C('Pasadena', 'CA', -118.14, 34.15), C('Palo Alto', 'CA', -122.14, 37.44),
  C('Santa Clara', 'CA', -121.96, 37.35), C('Bakersfield', 'CA', -119.02, 35.37), C('Santa Barbara', 'CA', -119.70, 34.42),
  // Texas
  C('Houston', 'TX', -95.37, 29.76), C('Dallas', 'TX', -96.80, 32.78), C('Austin', 'TX', -97.74, 30.27),
  C('San Antonio', 'TX', -98.49, 29.42), C('Fort Worth', 'TX', -97.33, 32.76), C('El Paso', 'TX', -106.49, 31.76),
  C('Plano', 'TX', -96.70, 33.02), C('Taylor', 'TX', -97.41, 30.57),
  // New York
  C('New York City', 'NY', -74.01, 40.71), C('New York', 'NY', -74.01, 40.71), C('Buffalo', 'NY', -78.88, 42.89),
  C('Rochester', 'NY', -77.61, 43.16), C('Albany', 'NY', -73.76, 42.65), C('Syracuse', 'NY', -76.15, 43.05),
  // Florida
  C('Miami', 'FL', -80.19, 25.76), C('Orlando', 'FL', -81.38, 28.54), C('Tampa', 'FL', -82.46, 27.95),
  C('Jacksonville', 'FL', -81.66, 30.33), C('Tallahassee', 'FL', -84.28, 30.44), C('Fort Lauderdale', 'FL', -80.14, 26.12),
  // Illinois
  C('Chicago', 'IL', -87.63, 41.88), C('Springfield', 'IL', -89.65, 39.80), C('Naperville', 'IL', -88.15, 41.75), C('Peoria', 'IL', -89.59, 40.69),
  // Pennsylvania
  C('Philadelphia', 'PA', -75.17, 39.95), C('Pittsburgh', 'PA', -79.99, 40.44), C('Harrisburg', 'PA', -76.88, 40.27), C('Allentown', 'PA', -75.49, 40.61),
  // New Jersey
  C('Newark', 'NJ', -74.17, 40.74), C('Jersey City', 'NJ', -74.08, 40.73), C('Trenton', 'NJ', -74.76, 40.22), C('Princeton', 'NJ', -74.66, 40.36),
  // Washington
  C('Seattle', 'WA', -122.33, 47.61), C('Spokane', 'WA', -117.43, 47.66), C('Tacoma', 'WA', -122.44, 47.25),
  C('Olympia', 'WA', -122.90, 47.04), C('Bellevue', 'WA', -122.20, 47.61),
  // New England
  C('Boston', 'MA', -71.06, 42.36), C('Cambridge', 'MA', -71.11, 42.37), C('Worcester', 'MA', -71.80, 42.26),
  C('Hartford', 'CT', -72.68, 41.76), C('New Haven', 'CT', -72.93, 41.31), C('Stamford', 'CT', -73.54, 41.05),
  C('Providence', 'RI', -71.41, 41.82), C('Burlington', 'VT', -73.21, 44.48), C('Manchester', 'NH', -71.46, 42.99),
  C('Concord', 'NH', -71.54, 43.21), C('Portland, ME', 'ME', -70.26, 43.66),
  // Mid-Atlantic
  C('Washington, DC', 'DC', -77.04, 38.91), C('Washington DC', 'DC', -77.04, 38.91), C('Washington', 'DC', -77.04, 38.91),
  C('Baltimore', 'MD', -76.61, 39.29), C('Annapolis', 'MD', -76.49, 38.98), C('Wilmington', 'DE', -75.55, 39.74),
  C('Dover', 'DE', -75.52, 39.16), C('Richmond', 'VA', -77.44, 37.54), C('Virginia Beach', 'VA', -75.98, 36.85),
  C('Arlington', 'VA', -77.10, 38.88), C('Charleston, WV', 'WV', -81.63, 38.35),
  // Southeast
  C('Atlanta', 'GA', -84.39, 33.75), C('Savannah', 'GA', -81.10, 32.08), C('Charlotte', 'NC', -80.84, 35.23),
  C('Raleigh', 'NC', -78.64, 35.78), C('Durham', 'NC', -78.90, 35.99), C('Charleston', 'SC', -79.93, 32.78),
  C('Columbia', 'SC', -81.03, 34.00), C('Nashville', 'TN', -86.78, 36.16), C('Memphis', 'TN', -90.05, 35.15),
  C('Knoxville', 'TN', -83.92, 35.96), C('Birmingham', 'AL', -86.80, 33.52), C('Montgomery', 'AL', -86.30, 32.37),
  C('Jackson', 'MS', -90.18, 32.30), C('Louisville', 'KY', -85.76, 38.25), C('Lexington', 'KY', -84.50, 38.04),
  // Great Lakes
  C('Columbus', 'OH', -83.00, 39.96), C('Cleveland', 'OH', -81.69, 41.50), C('Cincinnati', 'OH', -84.51, 39.10),
  C('Detroit', 'MI', -83.05, 42.33), C('Grand Rapids', 'MI', -85.67, 42.96), C('Lansing', 'MI', -84.56, 42.73),
  C('Indianapolis', 'IN', -86.16, 39.77), C('Milwaukee', 'WI', -87.91, 43.04), C('Madison', 'WI', -89.40, 43.07),
  C('Minneapolis', 'MN', -93.27, 44.98), C('Saint Paul', 'MN', -93.09, 44.95),
  // Central Plains
  C('Kansas City', 'MO', -94.58, 39.10), C('St. Louis', 'MO', -90.20, 38.63), C('Des Moines', 'IA', -93.61, 41.59),
  C('Wichita', 'KS', -97.34, 37.69), C('Topeka', 'KS', -95.68, 39.05), C('Omaha', 'NE', -95.93, 41.26),
  C('Lincoln', 'NE', -96.70, 40.81), C('Fargo', 'ND', -96.79, 46.88), C('Bismarck', 'ND', -100.78, 46.81),
  C('Sioux Falls', 'SD', -96.73, 43.55), C('Oklahoma City', 'OK', -97.52, 35.47), C('Tulsa', 'OK', -95.99, 36.15),
  C('Little Rock', 'AR', -92.29, 34.75), C('New Orleans', 'LA', -90.07, 29.95), C('Baton Rouge', 'LA', -91.15, 30.45),
  // Mountain West
  C('Denver', 'CO', -104.99, 39.74), C('Boulder', 'CO', -105.27, 40.01), C('Salt Lake City', 'UT', -111.89, 40.76),
  C('Phoenix', 'AZ', -112.07, 33.45), C('Tucson', 'AZ', -110.97, 32.22), C('Albuquerque', 'NM', -106.65, 35.08),
  C('Santa Fe', 'NM', -105.94, 35.69), C('Las Vegas', 'NV', -115.14, 36.17), C('Reno', 'NV', -119.81, 39.53),
  C('Boise', 'ID', -116.20, 43.62), C('Billings', 'MT', -108.50, 45.78), C('Cheyenne', 'WY', -104.82, 41.14),
  // Oregon
  C('Portland', 'OR', -122.68, 45.52), C('Salem', 'OR', -123.04, 44.94), C('Eugene', 'OR', -123.09, 44.05),
  C('Bend', 'OR', -121.31, 44.06), C('Medford', 'OR', -122.88, 42.33),
]

const BY_NAME = new Map<string, CityGeo>()
for (const city of CITY_GEO) if (!BY_NAME.has(city.name.toLowerCase())) BY_NAME.set(city.name.toLowerCase(), city)

/** "Los Angeles Office" -> "Los Angeles" */
export function officeCityName(office: string) {
  return office.replace(/\s+office$/i, '').trim()
}

/** Find a city's coordinates from a record city or an office name; null when unknown. */
export function findCityGeo(raw?: string | null): CityGeo | null {
  const text = officeCityName((raw || '').trim().replace(/\s+/g, ' '))
  if (!text) return null
  const direct = BY_NAME.get(text.toLowerCase()) || BY_NAME.get(normalizeCityName(text).toLowerCase())
  if (direct) return direct
  // "Springfield, MO" style: same name in another state is not the city we know
  const state = resolveState(text)
  const base = BY_NAME.get(normalizeCityName(text).toLowerCase())
  return base && base.state === state ? base : null
}

/** Regions large enough that a county view is worth showing. */
export const COUNTY_VIEW_REGIONS = new Set(['California', 'Texas', 'New York', 'Florida'])
