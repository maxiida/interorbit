import type { AiClassifyRequest } from '@/lib/ai/types'

export const RELATION_TYPE_OPTIONS = ['Government Agencies', 'Media & KOLs', 'Associations & Experts', 'Other', 'Insufficient Info'] as const

export const ADMIN_LEVEL_OPTIONS = [
  'Federal',
  'State',
  'County',
  'City',
  'Town & Local',
] as const

export const TITLE_LEVEL_OPTIONS = ['Senior', 'Mid-level', 'Junior'] as const

interface BuildClassificationPromptParams {
  input: AiClassifyRequest
  targetOptions: readonly string[]
  missingFields: string[]
  ruleView: {
    stakeholderType: string | null
    targetCategoryList: string | null
    adminLevel: string | null
    titleLevel: string | null
  }
}

const PROMPT_ROLE = 'You are Orbit, the assistant for Interorbit, a relationship management system. Here you act as the classification normalizer: you do not decide the final classification; you turn unfamiliar input into structured signals that the rule engine uses to reach the final result. Output strict JSON only, with no explanation and no markdown.'

const JUDGMENT_GUIDE = [
  'Stakeholder type has exactly 5 values:',
  '  · Government Agencies: departments, offices, agencies, bureaus, commissions, authorities, city/county/state governments, courts, district attorneys, police, neighborhood councils and community boards',
  '  · Media & KOLs: newspapers, TV and radio stations, news sites, magazines, podcasts, creators, influencers, bloggers, KOLs',
  '  · Associations & Experts: trade associations, societies, chambers of commerce, foundations, coalitions, experts, professors, researchers',
  '  · Other: clearly outside the stakeholder taxonomy (ordinary businesses, hotel managers, anyone who is not government, media, an association, an expert or a creator)',
  '  · Insufficient Info: may belong to the taxonomy, but the information is thin, unclear, or the rules and AI disagree; output "Insufficient Info" for manual review. Uncertainty is not a data problem',
  'Government level has 5 values:',
  '  · Federal: federal agencies, Congress, national media headquarters',
  '  · State: state agencies, the governor\'s office, state legislature, statewide media and associations',
  '  · County: county governments, county boards and agencies',
  '  · City: city governments, mayor\'s offices, municipal departments',
  '  · Town & Local: towns, villages, townships, boroughs, neighborhoods, community boards, school districts',
  'Seniority has 3 values:',
  '  · Senior: heads and deputy heads of agencies, governors, mayors, commissioners; editors-in-chief, executive editors, publishers, station managers; association presidents, chairs and vice chairs',
  '  · Mid-level: directors, section and division chiefs, program managers; section editors, desk editors, managing producers; executive directors and secretaries of associations',
  '  · Junior: other staff, analysts, specialists, coordinators; reporters, producers, hosts; association staff',
  'Target segments (choose targetCandidates by organization and department):',
  '  Government Agencies (11):',
  '  · State & Local Government: mayor\'s and governor\'s offices, city councils, county boards, legislatures',
  '  · Industry Regulators: agencies that regulate or license an industry (housing, building, labor, energy, insurance, health, technology)',
  '  · Economic Development Agencies: economic development, commerce, budget, finance, audit, statistics',
  '  · Consumer Protection & Trade: consumer affairs, trade commissions, business licensing',
  '  · Tax Authorities: tax, revenue, assessor, comptroller',
  '  · Emergency Management & Safety: emergency management, fire departments, occupational safety, disaster preparedness',
  '  · Law Enforcement & Courts: police, sheriff, courts, district attorneys, attorney general, public defenders',
  '  · Environmental Agencies: environmental protection, natural resources, water, air quality',
  '  · Communications & Public Affairs: public affairs, communications and press offices, digital services',
  '  · Public Works & City Services: public works, sanitation, code enforcement, streets, transportation',
  '  · Community & Neighborhood Organizations: neighborhood councils, community boards, social services, workforce, veterans affairs',
  '  Media & KOLs (5):',
  '  · National Media ≥3: national newspapers, wire services, networks and their local bureaus',
  '  · State & Regional Media ≥3: statewide newspapers, TV and radio, regional public media',
  '  · Local Media ≥3: city newspapers, local TV and radio, local news sites',
  '  · Business Media ≥2: business, finance and tech outlets',
  '  · Creators & KOLs ≥3: creator accounts with a real audience, bloggers, podcasters, KOLs',
  '  Associations & Experts (5):',
  '  · Trade Associations: industry associations and professional societies',
  '  · Chambers of Commerce: chambers, business councils, boards of trade',
  '  · Business Alliances & Coalitions: alliances, coalitions, innovation districts, business parks',
  '  · Universities & Think Tanks: universities, research centers, policy institutes',
  '  · Industry Experts: recognized experts, professors, researchers, advisors',
  '  For a government body not listed, pick the closest category and say "closest match" in reason',
  '  ⚠️ Neighborhood councils and community boards are Government Agencies, with category "Community & Neighborhood Organizations"',
  '  ⚠️ Platform companies (TikTok, YouTube, Instagram and similar) are not specific creators; if it is unclear whether this is a platform partnership, a media resource or a business relationship, output stakeholder type "Insufficient Info", targetCandidates [], and classificationStatus "SUCCESS"',
  'Only output classificationStatus "AI_INFO_ANOMALY" for garbage, test data, or input that cannot form a real relationship. Thin information, low confidence, a missing category or a need for manual review are not anomalies',
] as const

const OUTPUT_SCHEMA = `{
  "orgNature":"nature of the organization, at most 6 words",
  "relationCandidates":["candidate stakeholder type 1","candidate stakeholder type 2"],
  "targetCandidates":["candidate category 1","candidate category 2","candidate category 3"],
  "adminLevelHint":"government level candidate",
  "titleLevelHint":"seniority candidate",
  "classificationStatus":"SUCCESS or AI_INFO_ANOMALY",
  "reason":"explanation in English, at most 20 words"
}`

export function buildClassificationPrompt({
  input,
  targetOptions,
  missingFields,
  ruleView,
}: BuildClassificationPromptParams) {
  return `${PROMPT_ROLE}

Output rules:
- relationCandidates: choose only from ${JSON.stringify(RELATION_TYPE_OPTIONS)}, ordered by confidence; return ["Other"] when clearly outside the taxonomy and ["Insufficient Info"] when you cannot decide; never leave it empty
- targetCandidates: choose only from ${JSON.stringify(targetOptions)}, ordered by confidence; pick the closest category even without a perfect match; if the stakeholder type is "Other", return ["Other"]; return [] only when the information is severely lacking or contradictory. Ordinary uncertainty is not a reason to return [] — pick the closest one
  For Media & KOLs, use adminLevelHint: Federal → "National Media ≥3"; State → "State & Regional Media ≥3"; County, City or Town & Local → "Local Media ≥3"; individual creators → "Creators & KOLs ≥3"; business outlets → "Business Media ≥2"
- adminLevelHint: choose only from ${JSON.stringify(ADMIN_LEVEL_OPTIONS)}
- titleLevelHint: choose only from ${JSON.stringify(TITLE_LEVEL_OPTIONS)}
- classificationStatus: default "SUCCESS"; "AI_INFO_ANOMALY" only for garbage, test data or input that cannot form a real relationship
- Never output values outside these lists
- Prefer "Insufficient Info" over guessing; do not output "AI_INFO_ANOMALY" because of low confidence, a missing category or a need for manual review

Guidelines:
${JUDGMENT_GUIDE.map((line) => `- ${line}`).join('\n')}

How the system works:
- Layer 1 is lightweight rules: their first pass and confidence are given below
- Layer 2 is your job: normalize the input and output structured candidate signals
- Layer 3 is the system's rules, which converge on the final result; you do not decide it
- If the rules already reached a medium- or high-confidence judgment, do not try to overturn it

Input:
City: ${input.city || ''}
Organization: ${input.orgName || ''}
Department: ${input.department || ''}
Title: ${input.contactTitle || ''}
Contact name: ${input.contactName || ''}
Contact info: ${input.contactInfo || ''}
Owner's unit: ${input.maintainerOrg || ''}
Notes: ${input.remark || ''}

Rule first pass:
${JSON.stringify(ruleView)}

Fields to review: ${missingFields.length ? missingFields.join(', ') : 'all fields'}

Output strict JSON:
${OUTPUT_SCHEMA}`
}
