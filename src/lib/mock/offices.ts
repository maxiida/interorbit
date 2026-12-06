// Demo office directory: every office the demo knows, with its street address, phone, time zone and remit.
// Regions, the Members directory, the Office / Region panels, the org dictionary and approvals all read this list,
// so an office named anywhere in the demo has an address, a map pin and people behind it.
// Phone numbers use the 555-01xx range, which is reserved for fiction.

export interface DemoOffice {
  name: string;
  region: string;
  city: string;
  state: string;
  street: string;
  suite: string;
  zip: string;
  areaCode: string;
  /** IANA time zone */
  timeZone: string;
  opened: number;
  /** Main office of its region (where the regional director sits) */
  hub?: boolean;
  focus: string[];
  about: string;
}

export interface DemoRegion {
  name: string;
  hub: string;
  timeZoneLabel: string;
  focus: string[];
  about: string;
}

const O = (
  name: string, region: string, city: string, state: string, street: string, suite: string, zip: string,
  areaCode: string, timeZone: string, opened: number, focus: string[], about: string, hub = false,
): DemoOffice => ({ name, region, city, state, street, suite, zip, areaCode, timeZone, opened, hub, focus, about });

const PT = 'America/Los_Angeles';
const MT = 'America/Denver';
const AZ = 'America/Phoenix';
const CT = 'America/Chicago';
const ET = 'America/New_York';
const DET = 'America/Detroit';

export const HQ_OFFICE: DemoOffice = O(
  'HQ', 'HQ', 'San Jose', 'CA', '50 West San Fernando Street', 'Suite 1500', '95113', '408', PT, 2014,
  ['Federal affairs', 'Corporate communications', 'Investor relations', 'Trade & export policy', 'Strategy & insights'],
  'Headquarters. Sets the relationship strategy for every region, owns national and federal contacts, and runs the playbooks the field offices use.',
  true,
);

export const DEMO_OFFICES: DemoOffice[] = [
  // California
  O('Los Angeles Office', 'California', 'Los Angeles', 'CA', '633 West 5th Street', 'Suite 2600', '90071', '213', PT, 2016,
    ['Local government', 'Community relations', 'Labor & workforce', 'Media relations'],
    'Covers Los Angeles County and its 88 cities, the Vernon data center site and the Southern California utilities.'),
  O('San Francisco Office', 'California', 'San Francisco', 'CA', '101 California Street', 'Suite 2450', '94111', '415', PT, 2015,
    ['State regulators', 'Bay Area cities', 'Industry associations', 'Media relations'],
    'Works the Bay Area: CPUC, the Silicon Valley business groups and the region’s newsrooms, alongside HQ in San Jose.'),
  O('San Diego Office', 'California', 'San Diego', 'CA', '401 B Street', 'Suite 1100', '92101', '619', PT, 2019,
    ['Local government', 'Universities', 'Cross-border trade'],
    'Covers San Diego and Imperial counties, the UC San Diego partnership and cross-border supply chain issues.'),
  O('Sacramento Office', 'California', 'Sacramento', 'CA', '1215 K Street', 'Suite 1650', '95814', '916', PT, 2017,
    ['State legislature', 'Governor’s office', 'State agencies', 'Coalitions'],
    'Two blocks from the State Capitol. Runs the legislative calendar, bill tracking and agency relationships for California.', true),

  // Texas
  O('Houston Office', 'Texas', 'Houston', 'TX', '811 Main Street', 'Suite 2900', '77002', '713', CT, 2018,
    ['Energy & utilities', 'Local government', 'Port & logistics'],
    'Regional hub for Texas. Works ERCOT, the Port of Houston and the Harris County economic development team.', true),
  O('Dallas Office', 'Texas', 'Dallas', 'TX', '2100 Ross Avenue', 'Suite 1800', '75201', '214', CT, 2019,
    ['Business community', 'North Texas cities', 'Media relations'],
    'Covers Dallas–Fort Worth: the chambers, the North Texas cities and the regional business press.'),
  O('Austin Office', 'Texas', 'Austin', 'TX', '111 Congress Avenue', 'Suite 1400', '78701', '512', CT, 2020,
    ['State legislature', 'Governor’s office', 'Taylor fab site'],
    'Next to the Capitol. Handles the Legislature, the Governor’s economic development office and the Taylor fab incentives.'),
  O('San Antonio Office', 'Texas', 'San Antonio', 'TX', '300 Convent Street', 'Suite 1600', '78205', '210', CT, 2023,
    ['Workforce programs', 'Military & defense', 'Local government'],
    'Opened in 2023 for the technician training partnership with the Alamo Colleges and the defense community.'),

  // New York
  O('New York City Office', 'New York', 'New York City', 'NY', '1345 Avenue of the Americas', '22nd Floor', '10105', '212', ET, 2015,
    ['National media', 'Investors & analysts', 'City government'],
    'Regional hub for New York. Close to the national newsrooms and the sell-side analysts who cover the company.', true),
  O('Albany Office', 'New York', 'Albany', 'NY', '80 State Street', 'Suite 900', '12207', '518', ET, 2025,
    ['State legislature', 'State agencies', 'Empire State Development'],
    'Opened in 2025 to cover the Legislature and Empire State Development full time.'),
  O('Buffalo Office', 'New York', 'Buffalo', 'NY', '50 Fountain Plaza', 'Suite 1200', '14202', '716', ET, 2021,
    ['Local government', 'Universities', 'Energy & utilities'],
    'Covers Western New York, the University at Buffalo and the regional grid operators.'),
  O('Rochester Office', 'New York', 'Rochester', 'NY', '280 East Broad Street', 'Suite 400', '14604', '585', ET, 2022,
    ['Universities', 'Supplier network', 'Workforce programs'],
    'Works the optics and photonics supplier base and the RIT and University of Rochester programs.'),

  // Florida
  O('Miami Office', 'Florida', 'Miami', 'FL', '200 South Biscayne Boulevard', 'Suite 3100', '33131', '305', ET, 2018,
    ['Trade & logistics', 'Local government', 'Spanish-language media'],
    'Regional hub for Florida. Covers Miami-Dade, PortMiami and the Latin America trade community.', true),
  O('Orlando Office', 'Florida', 'Orlando', 'FL', '200 South Orange Avenue', 'Suite 1900', '32801', '407', ET, 2019,
    ['Local government', 'Universities', 'Simulation & defense'],
    'Covers Central Florida, UCF and the simulation and training cluster around Research Park.'),
  O('Tampa Office', 'Florida', 'Tampa', 'FL', '100 North Tampa Street', 'Suite 2200', '33602', '813', ET, 2022,
    ['Business community', 'Energy & utilities', 'Media relations'],
    'Covers the Tampa Bay area, the regional utilities and the Tampa Bay business press.'),
  O('Tallahassee Office', 'Florida', 'Tallahassee', 'FL', '215 South Monroe Street', 'Suite 600', '32301', '850', ET, 2020,
    ['State legislature', 'Governor’s office', 'State agencies'],
    'Across from the Capitol. Runs the session calendar and the state agency relationships for Florida.'),

  // Illinois
  O('Chicago Office', 'Illinois', 'Chicago', 'IL', '233 South Wacker Drive', 'Suite 4100', '60606', '312', CT, 2016,
    ['City government', 'Business community', 'Media relations', 'Investors'],
    'Regional hub for Illinois, in Willis Tower. Covers the City, Cook County and the Chicago business press.', true),
  O('Springfield Office', 'Illinois', 'Springfield', 'IL', '1 North Old State Capitol Plaza', 'Suite 525', '62701', '217', CT, 2021,
    ['State legislature', 'State agencies'],
    'Covers the General Assembly and the Illinois Commerce Commission.'),
  O('Naperville Office', 'Illinois', 'Naperville', 'IL', '1755 Park Street', 'Suite 200', '60563', '630', CT, 2020,
    ['Research labs', 'Suburban cities', 'Workforce programs'],
    'Covers the western suburbs, Argonne and Fermilab, and the I-88 research corridor.'),

  // Pennsylvania
  O('Philadelphia Office', 'Pennsylvania', 'Philadelphia', 'PA', '1735 Market Street', 'Suite 3300', '19103', '215', ET, 2017,
    ['City government', 'Universities', 'Media relations'],
    'Regional hub for Pennsylvania. Covers Southeastern Pennsylvania, Penn and Drexel, and the Philadelphia press.', true),
  O('Pittsburgh Office', 'Pennsylvania', 'Pittsburgh', 'PA', '301 Grant Street', 'Suite 2000', '15219', '412', ET, 2019,
    ['Universities', 'Energy & utilities', 'Local government'],
    'Covers Western Pennsylvania, the Carnegie Mellon robotics and AI partnership and the regional energy companies.'),
  O('Harrisburg Office', 'Pennsylvania', 'Harrisburg', 'PA', '17 North Second Street', 'Suite 1100', '17101', '717', ET, 2021,
    ['State legislature', 'Governor’s office', 'State agencies'],
    'Covers the General Assembly, the Governor’s Action Team and the Department of Environmental Protection.'),

  // New Jersey
  O('Newark Office', 'New Jersey', 'Newark', 'NJ', '1 Gateway Center', 'Suite 2600', '07102', '973', ET, 2018,
    ['Local government', 'Port & logistics', 'Community relations'],
    'Regional hub for New Jersey. Covers Essex County, Port Newark and the North Jersey cities.', true),
  O('Jersey City Office', 'New Jersey', 'Jersey City', 'NJ', '30 Hudson Street', '17th Floor', '07302', '201', ET, 2021,
    ['Financial services', 'Business community'],
    'Covers the Hudson waterfront and the financial services firms that run on our data center capacity.'),
  O('Trenton Office', 'New Jersey', 'Trenton', 'NJ', '150 West State Street', 'Suite 210', '08608', '609', ET, 2022,
    ['State legislature', 'State agencies', 'Board of Public Utilities'],
    'Covers the Legislature, the Economic Development Authority and the Board of Public Utilities.'),
  O('Princeton Office', 'New Jersey', 'Princeton', 'NJ', '100 Overlook Center', '2nd Floor', '08540', '609', ET, 2023,
    ['Universities', 'Research partners'],
    'Covers Princeton University, Rutgers and the Route 1 research corridor.'),

  // Washington
  O('Seattle Office', 'Washington', 'Seattle', 'WA', '1201 Third Avenue', 'Suite 3400', '98101', '206', PT, 2016,
    ['Cloud partners', 'City government', 'Media relations'],
    'Regional hub for Washington. Works the cloud partners, the City of Seattle and King County.', true),
  O('Spokane Office', 'Washington', 'Spokane', 'WA', '601 West First Avenue', 'Suite 1400', '99201', '509', PT, 2022,
    ['Energy & utilities', 'Local government', 'Data center sites'],
    'Covers Eastern Washington, the public utility districts and the Quincy data center sites.'),
  O('Olympia Office', 'Washington', 'Olympia', 'WA', '1063 Capitol Way South', 'Suite 202', '98501', '360', PT, 2020,
    ['State legislature', 'Governor’s office', 'State agencies'],
    'Covers the Legislature, the Department of Commerce and the Utilities and Transportation Commission.'),
  O('Bellevue Office', 'Washington', 'Bellevue', 'WA', '10900 NE 8th Street', 'Suite 1000', '98004', '425', PT, 2021,
    ['Business community', 'Eastside cities', 'Workforce programs'],
    'Covers the Eastside cities and the technology employers along I-405.'),

  // New England
  O('Boston Office', 'New England', 'Boston', 'MA', '100 Federal Street', '20th Floor', '02110', '617', ET, 2016,
    ['State legislature', 'Universities', 'Media relations'],
    'Regional hub for New England. Covers the State House, MIT and Harvard, and the Boston press.', true),
  O('Hartford Office', 'New England', 'Hartford', 'CT', '185 Asylum Street', 'Suite 1500', '06103', '860', ET, 2019,
    ['State legislature', 'Insurance & finance', 'Defense suppliers'],
    'Covers Connecticut: the General Assembly, the insurance carriers and the aerospace and defense supplier base.'),
  O('Providence Office', 'New England', 'Providence', 'RI', '1 Financial Plaza', 'Suite 1400', '02903', '401', ET, 2022,
    ['State government', 'Universities', 'Offshore wind'],
    'Covers Rhode Island state government, Brown University and the offshore wind developers.'),
  O('Manchester Office', 'New England', 'Manchester', 'NH', '900 Elm Street', 'Suite 1100', '03101', '603', ET, 2023,
    ['State government', 'Business community'],
    'Covers New Hampshire, Vermont and Maine from one small team.'),

  // Mid-Atlantic
  O('Washington, DC Office', 'Mid-Atlantic', 'Washington, DC', 'DC', '1101 Pennsylvania Avenue NW', 'Suite 600', '20004', '202', ET, 2015,
    ['Congress', 'Federal agencies', 'Think tanks', 'Trade associations'],
    'Regional hub for the Mid-Atlantic and the company’s presence on Capitol Hill, working with HQ federal affairs.', true),
  O('Baltimore Office', 'Mid-Atlantic', 'Baltimore', 'MD', '100 International Drive', 'Suite 2300', '21202', '410', ET, 2018,
    ['Local government', 'Port & logistics', 'Universities'],
    'Covers Baltimore, the Port of Baltimore and Johns Hopkins.'),
  O('Richmond Office', 'Mid-Atlantic', 'Richmond', 'VA', '901 East Byrd Street', 'Suite 1700', '23219', '804', ET, 2020,
    ['State legislature', 'Data center sites', 'Energy & utilities'],
    'Covers the Virginia General Assembly, Dominion Energy and the Northern Virginia data center counties.'),
  O('Annapolis Office', 'Mid-Atlantic', 'Annapolis', 'MD', '410 Severn Avenue', 'Suite 300', '21403', '410', ET, 2023,
    ['State legislature', 'State agencies'],
    'Covers the Maryland General Assembly and the Department of Commerce during session.'),

  // Southeast
  O('Atlanta Office', 'Southeast', 'Atlanta', 'GA', '1180 Peachtree Street NE', 'Suite 2000', '30309', '404', ET, 2017,
    ['State government', 'Business community', 'Universities'],
    'Regional hub for the Southeast. Covers Georgia state government, Georgia Tech and the Metro Atlanta Chamber.', true),
  O('Charlotte Office', 'Southeast', 'Charlotte', 'NC', '301 South College Street', 'Suite 2800', '28202', '704', ET, 2018,
    ['Financial services', 'Energy & utilities', 'Local government'],
    'Covers Charlotte, the banks headquartered there and Duke Energy.'),
  O('Raleigh Office', 'Southeast', 'Raleigh', 'NC', '150 Fayetteville Street', 'Suite 1300', '27601', '919', ET, 2021,
    ['State legislature', 'Research Triangle', 'Universities'],
    'Covers the North Carolina General Assembly and the Research Triangle universities.'),
  O('Nashville Office', 'Southeast', 'Nashville', 'TN', '511 Union Street', 'Suite 1500', '37219', '615', CT, 2022,
    ['State government', 'Energy & utilities', 'Healthcare'],
    'Covers Tennessee and Kentucky state government and the Tennessee Valley Authority.'),

  // Great Lakes
  O('Detroit Office', 'Great Lakes', 'Detroit', 'MI', '500 Woodward Avenue', 'Suite 2500', '48226', '313', DET, 2017,
    ['Automotive', 'Local government', 'Labor & workforce'],
    'Covers Michigan, the automotive OEMs that buy our chips and the UAW locals.'),
  O('Columbus Office', 'Great Lakes', 'Columbus', 'OH', '41 South High Street', 'Suite 2400', '43215', '614', ET, 2018,
    ['State government', 'Data center sites', 'Universities'],
    'Regional hub for the Great Lakes. Covers the Ohio Statehouse, JobsOhio and the New Albany data center campus.', true),
  O('Minneapolis Office', 'Great Lakes', 'Minneapolis', 'MN', '80 South 8th Street', 'Suite 3300', '55402', '612', CT, 2021,
    ['State government', 'Healthcare', 'Business community'],
    'Covers Minnesota and Wisconsin state government and the medical device companies.'),
  O('Indianapolis Office', 'Great Lakes', 'Indianapolis', 'IN', '111 Monument Circle', 'Suite 3500', '46204', '317', ET, 2022,
    ['State government', 'Universities', 'Supplier network'],
    'Covers the Indiana Statehouse, Purdue and the Indiana Economic Development Corporation.'),
  O('Milwaukee Office', 'Great Lakes', 'Milwaukee', 'WI', '833 East Michigan Street', 'Suite 1400', '53202', '414', CT, 2024,
    ['Manufacturing', 'Local government'],
    'Opened in 2024 to cover Southeast Wisconsin manufacturing and the Mount Pleasant site.'),

  // Central Plains
  O('Kansas City Office', 'Central Plains', 'Kansas City', 'MO', '2345 Grand Boulevard', 'Suite 1600', '64108', '816', CT, 2018,
    ['Local government', 'Business community', 'Data center sites'],
    'Regional hub for the Central Plains. Covers both Kansas Cities, the KC Chamber and the regional data center sites.', true),
  O('St. Louis Office', 'Central Plains', 'St. Louis', 'MO', '100 North Broadway', 'Suite 1700', '63102', '314', CT, 2019,
    ['State government', 'Universities', 'Defense suppliers'],
    'Covers Missouri state government, Washington University and the geospatial and defense cluster.'),
  O('Omaha Office', 'Central Plains', 'Omaha', 'NE', '1650 Farnam Street', 'Suite 1200', '68102', '402', CT, 2022,
    ['Energy & utilities', 'Data center sites', 'State government'],
    'Covers Nebraska, Iowa and the Dakotas, including the public power districts.'),
  O('Oklahoma City Office', 'Central Plains', 'Oklahoma City', 'OK', '100 North Broadway Avenue', 'Suite 2900', '73102', '405', CT, 2023,
    ['Energy & utilities', 'State government'],
    'Covers Oklahoma and Arkansas, the regional grid operator and the state commerce departments.'),
  O('New Orleans Office', 'Central Plains', 'New Orleans', 'LA', '201 St. Charles Avenue', 'Suite 2500', '70170', '504', CT, 2024,
    ['Port & logistics', 'Energy & utilities', 'State government'],
    'Covers Louisiana, the Port of New Orleans and the Gulf Coast energy companies.'),

  // Mountain West
  O('Denver Office', 'Mountain West', 'Denver', 'CO', '1700 Lincoln Street', 'Suite 3200', '80203', '303', MT, 2017,
    ['State legislature', 'Water & environment', 'Business community'],
    'Regional hub for the Mountain West. Covers the Colorado Capitol, the water districts and the Denver business community.', true),
  O('Phoenix Office', 'Mountain West', 'Phoenix', 'AZ', '2 North Central Avenue', 'Suite 1800', '85004', '602', AZ, 2018,
    ['Fab sites', 'Water & environment', 'State government'],
    'Covers Arizona, the Chandler packaging site, the Central Arizona Project and the Arizona Commerce Authority.'),
  O('Salt Lake City Office', 'Mountain West', 'Salt Lake City', 'UT', '222 South Main Street', 'Suite 1730', '84101', '801', MT, 2021,
    ['State government', 'Business community', 'Workforce programs'],
    'Covers Utah, Idaho and Wyoming, the Silicon Slopes employers and the state workforce programs.'),
  O('Las Vegas Office', 'Mountain West', 'Las Vegas', 'NV', '3800 Howard Hughes Parkway', 'Suite 1000', '89169', '702', PT, 2023,
    ['Data center sites', 'Energy & utilities', 'Local government'],
    'Covers Nevada, the Reno–Tahoe industrial center and NV Energy.'),

  // Oregon
  O('Portland Office', 'Oregon', 'Portland', 'OR', '1211 SW Fifth Avenue', 'Suite 1900', '97204', '503', PT, 2017,
    ['Local government', 'Semiconductor cluster', 'Media relations'],
    'Regional hub for Oregon. Covers the Portland metro, the Hillsboro semiconductor cluster and the regional press.', true),
  O('Salem Office', 'Oregon', 'Salem', 'OR', '388 State Street', 'Suite 420', '97301', '503', PT, 2021,
    ['State legislature', 'Governor’s office', 'State agencies'],
    'Covers the Oregon Legislature, Business Oregon and the CHIPS Act grant office.'),
  O('Eugene Office', 'Oregon', 'Eugene', 'OR', '975 Oak Street', 'Suite 800', '97401', '541', PT, 2024,
    ['Universities', 'Local government'],
    'Covers Southern Oregon, the University of Oregon and Oregon State.'),
];

export const DEMO_REGIONS: DemoRegion[] = [
  { name: 'California', hub: 'Sacramento Office', timeZoneLabel: 'Pacific time', focus: ['State legislature', 'Energy & permits', 'Local government', 'Media relations'], about: 'The company’s home state and largest region: HQ, the Vernon data center and the San Diego design center.' },
  { name: 'Texas', hub: 'Houston Office', timeZoneLabel: 'Central time', focus: ['Fab incentives', 'Energy & grid', 'State legislature', 'Workforce'], about: 'Home of the Taylor fab. Grid capacity and the state incentive package drive most of the work.' },
  { name: 'New York', hub: 'New York City Office', timeZoneLabel: 'Eastern time', focus: ['National media', 'Investors', 'State legislature', 'Universities'], about: 'National media and investor relationships, plus the upstate supplier and university network.' },
  { name: 'Florida', hub: 'Miami Office', timeZoneLabel: 'Eastern time', focus: ['Trade & logistics', 'State legislature', 'Universities', 'Defense'], about: 'Trade with Latin America, the Orlando simulation cluster and a short, busy legislative session.' },
  { name: 'Illinois', hub: 'Chicago Office', timeZoneLabel: 'Central time', focus: ['City government', 'Research labs', 'State legislature', 'Investors'], about: 'Chicago business community, the national labs and the General Assembly.' },
  { name: 'Pennsylvania', hub: 'Philadelphia Office', timeZoneLabel: 'Eastern time', focus: ['Universities', 'Energy', 'State legislature', 'Local government'], about: 'University partnerships in Philadelphia and Pittsburgh and the energy debate in Harrisburg.' },
  { name: 'New Jersey', hub: 'Newark Office', timeZoneLabel: 'Eastern time', focus: ['Port & logistics', 'Financial services', 'Utilities', 'Research'], about: 'Port Newark logistics, Hudson waterfront finance customers and the Board of Public Utilities.' },
  { name: 'Washington', hub: 'Seattle Office', timeZoneLabel: 'Pacific time', focus: ['Cloud partners', 'Energy & utilities', 'State legislature', 'Data center sites'], about: 'Cloud partners in Seattle and Bellevue and the public power that runs the Quincy data centers.' },
  { name: 'New England', hub: 'Boston Office', timeZoneLabel: 'Eastern time', focus: ['Universities', 'State legislatures', 'Defense suppliers', 'Offshore wind'], about: 'Six states, four offices: universities, the defense supplier base and clean energy policy.' },
  { name: 'Mid-Atlantic', hub: 'Washington, DC Office', timeZoneLabel: 'Eastern time', focus: ['Congress', 'Federal agencies', 'Data center sites', 'Think tanks'], about: 'Capitol Hill and the federal agencies, plus the Northern Virginia data center counties.' },
  { name: 'Southeast', hub: 'Atlanta Office', timeZoneLabel: 'Eastern & Central time', focus: ['State government', 'Energy & utilities', 'Universities', 'Financial services'], about: 'Seven states. Utilities, the Charlotte banks and the university research parks.' },
  { name: 'Great Lakes', hub: 'Columbus Office', timeZoneLabel: 'Eastern & Central time', focus: ['Automotive', 'Data center sites', 'State government', 'Labor'], about: 'Automotive customers, the New Albany data center campus and the labor unions across five states.' },
  { name: 'Central Plains', hub: 'Kansas City Office', timeZoneLabel: 'Central time', focus: ['Energy & utilities', 'Data center sites', 'State government', 'Agriculture tech'], about: 'Nine states. Public power, wind energy and the data center sites along I-80 and I-35.' },
  { name: 'Mountain West', hub: 'Denver Office', timeZoneLabel: 'Mountain & Pacific time', focus: ['Water & environment', 'Fab sites', 'State government', 'Energy'], about: 'Water is the issue: Colorado River allocations, the Arizona sites and the Nevada data centers.' },
  { name: 'Oregon', hub: 'Portland Office', timeZoneLabel: 'Pacific time', focus: ['Semiconductor cluster', 'State legislature', 'CHIPS grants', 'Universities'], about: 'The Hillsboro semiconductor cluster and the state’s CHIPS Act program.' },
];

const BY_NAME = new Map<string, DemoOffice>([[HQ_OFFICE.name, HQ_OFFICE], ...DEMO_OFFICES.map((o) => [o.name, o] as const)]);

export function findDemoOffice(name: string): DemoOffice | undefined {
  return BY_NAME.get(name.trim());
}

export function findDemoRegion(name: string): DemoRegion | undefined {
  return DEMO_REGIONS.find((r) => r.name === name);
}

export function officesOfRegion(region: string): DemoOffice[] {
  if (region === 'HQ') return [HQ_OFFICE];
  return DEMO_OFFICES.filter((o) => o.region === region);
}

export function officeAddressLines(office: DemoOffice): [string, string] {
  const city = office.city === 'Washington, DC' ? 'Washington' : office.city === 'New York City' ? 'New York' : office.city;
  return [`${office.street}, ${office.suite}`, `${city}, ${office.state} ${office.zip}`];
}

export function officeAddress(office: DemoOffice): string {
  return officeAddressLines(office).join(', ');
}

export function officeMainLine(office: DemoOffice): string {
  return `(${office.areaCode}) 555-0100`;
}

const TZ_ABBR: Record<string, string> = { [PT]: 'PT', [MT]: 'MT', [AZ]: 'MST', [CT]: 'CT', [ET]: 'ET', [DET]: 'ET' };
export function timeZoneAbbr(timeZone: string) {
  return TZ_ABBR[timeZone] || '';
}
