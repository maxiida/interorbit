import { SEGMENT_NAMES } from '@/lib/segments';

// Canonical 15-region list for demo/mock mode.
// All mock data must use names from this list.
export const REGION_LIST = [
  'California',
  'Texas',
  'New York',
  'Florida',
  'Illinois',
  'Pennsylvania',
  'New Jersey',
  'Washington',
  'New England',
  'Mid-Atlantic',
  'Southeast',
  'Great Lakes',
  'Central Plains',
  'Mountain West',
  'Oregon',
] as const;

export type Region = typeof REGION_LIST[number];

// Segment list for demo/mock mode.
export const TARGET_LIST = SEGMENT_NAMES;

export type TargetItem = string;

// Local offices per region used in demo filtering.
export const REGION_LOCAL_OFFICES: Record<string, string[]> = {
  'California': ['Los Angeles Office', 'San Diego Office', 'San Francisco Office'],
  'Texas': ['Houston Office', 'Dallas Office'],
  'New York': ['New York City Office', 'Buffalo Office'],
  'Florida': ['Miami Office', 'Orlando Office'],
  'Illinois': ['Chicago Office', 'Naperville Office'],
  'Pennsylvania': ['Philadelphia Office', 'Pittsburgh Office'],
  'New Jersey': ['Newark Office', 'Jersey City Office'],
  'Washington': ['Seattle Office', 'Spokane Office'],
  'New England': ['Boston Office', 'Hartford Office'],
  'Mid-Atlantic': ['Washington, DC Office', 'Baltimore Office'],
  'Southeast': ['Atlanta Office', 'Charlotte Office'],
  'Great Lakes': ['Detroit Office', 'Columbus Office'],
  'Central Plains': ['Kansas City Office', 'St. Louis Office'],
  'Mountain West': ['Denver Office', 'Phoenix Office'],
  'Oregon': ['Portland Office', 'Salem Office'],
};

// Main cities per region used by demo dashboards.
export const REGION_CITIES: Record<string, string[]> = {
  'California': ['Los Angeles', 'San Diego', 'San Francisco', 'San Jose', 'Sacramento', 'Oakland'],
  'Texas': ['Houston', 'Dallas', 'Austin', 'San Antonio', 'Fort Worth', 'El Paso'],
  'New York': ['New York City', 'Buffalo', 'Rochester', 'Albany', 'Syracuse'],
  'Florida': ['Miami', 'Orlando', 'Tampa', 'Jacksonville', 'Tallahassee'],
  'Illinois': ['Chicago', 'Naperville', 'Springfield', 'Peoria'],
  'Pennsylvania': ['Philadelphia', 'Pittsburgh', 'Harrisburg', 'Allentown'],
  'New Jersey': ['Newark', 'Jersey City', 'Trenton', 'Princeton'],
  'Washington': ['Seattle', 'Spokane', 'Tacoma', 'Bellevue', 'Olympia'],
  'New England': ['Boston', 'Hartford', 'Providence', 'Worcester', 'Cambridge', 'New Haven'],
  'Mid-Atlantic': ['Washington, DC', 'Baltimore', 'Richmond', 'Arlington', 'Annapolis', 'Wilmington'],
  'Southeast': ['Atlanta', 'Charlotte', 'Nashville', 'Raleigh', 'Birmingham', 'Louisville'],
  'Great Lakes': ['Detroit', 'Columbus', 'Minneapolis', 'Milwaukee', 'Cleveland', 'Indianapolis'],
  'Central Plains': ['Kansas City', 'St. Louis', 'Omaha', 'Oklahoma City', 'New Orleans', 'Des Moines'],
  'Mountain West': ['Denver', 'Phoenix', 'Salt Lake City', 'Las Vegas', 'Albuquerque', 'Boise'],
  'Oregon': ['Portland', 'Salem', 'Eugene', 'Bend', 'Medford'],
};
