import { performance } from 'node:perf_hooks'
import { loadEnvConfig } from '@next/env'
import { analyzeRecordClassification, DEFAULT_TARGET_OPTIONS } from '@/server/ai/classification/service'
import type { AiClassifyRequest } from '@/lib/ai/types'

loadEnvConfig(process.cwd())

type SampleCase = AiClassifyRequest & {
  name: string
}

// Evaluation cases. Use fictional organizations and titles only.
const SAMPLE_CASES: SampleCase[] = [
  { name: 'city-emergency', city: 'Los Angeles', orgName: 'Los Angeles Office of Emergency Management', department: 'Preparedness Division', contactTitle: 'Deputy Director' },
  { name: 'county-tax', city: 'Houston', orgName: 'Harbor County Tax Assessor', department: 'Business Assessments', contactTitle: 'Section Chief' },
  { name: 'state-regulator', city: 'Sacramento', orgName: 'California Department of Housing Standards', department: 'Licensing Office', contactTitle: 'Commissioner' },
  { name: 'federal-agency', city: 'Washington, DC', orgName: 'U.S. Department of Commerce', department: 'Office of Business Liaison', contactTitle: 'Program Manager' },
  { name: 'local-newspaper', city: 'Seattle', orgName: 'Puget Sound Herald', department: 'Metro Desk', contactTitle: 'Reporter' },
  { name: 'national-media', city: 'New York City', orgName: 'National Courier', department: 'Business Desk', contactTitle: 'Executive Editor' },
  { name: 'business-media', city: 'Chicago', orgName: 'Lakeshore Business Journal', department: 'Technology', contactTitle: 'Section Editor' },
  { name: 'creator', city: 'Austin', orgName: 'Independent creator', department: '', contactTitle: 'Content Creator' },
  { name: 'chamber', city: 'Denver', orgName: 'Front Range Chamber of Commerce', department: 'Policy Committee', contactTitle: 'Vice Chair' },
  { name: 'trade-association', city: 'Atlanta', orgName: 'Southeast Business Council', department: 'Member Services', contactTitle: 'Executive Secretary' },
  { name: 'university', city: 'Boston', orgName: 'Bayview University Urban Policy Institute', department: 'Research', contactTitle: 'Professor' },
  { name: 'neighborhood', city: 'Portland', orgName: 'Eastside Neighborhood Council', department: '', contactTitle: 'Chair' },
  { name: 'business', city: 'Miami', orgName: 'Coastal Logistics Holdings LLC', department: 'Operations', contactTitle: 'Manager' },
]

function parseArgs(argv: string[]) {
  const args = {
    noAI: false,
    repeat: 1,
    filter: '',
    json: false,
  }

  for (const arg of argv) {
    if (arg === '--no-ai') args.noAI = true
    else if (arg === '--json') args.json = true
    else if (arg.startsWith('--repeat=')) args.repeat = Math.max(1, Number(arg.slice('--repeat='.length)) || 1)
    else if (arg.startsWith('--filter=')) args.filter = arg.slice('--filter='.length).trim()
  }

  return args
}

function formatMs(value: number) {
  return `${value.toFixed(1)}ms`
}

function pad(value: string, width: number) {
  return value.length >= width ? value : `${value}${' '.repeat(width - value.length)}`
}

function printUsage() {
  console.log(`
Usage:
  npx tsx scripts/classification_eval.ts
  npx tsx scripts/classification_eval.ts --no-ai
  npx tsx scripts/classification_eval.ts --filter=Herald
  npx tsx scripts/classification_eval.ts --repeat=3
  npx tsx scripts/classification_eval.ts --json

Options:
  --no-ai           run the rule layer only, without calling the AI
  --filter=keyword  only run samples whose name or organization contains the keyword
  --repeat=N        run each sample N times to observe timing variance
  --json            print the full JSON output

Samples:
  SAMPLE_CASES in scripts/classification_eval.ts
`)
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const cases = SAMPLE_CASES.filter((item) => !args.filter || item.name.includes(args.filter) || item.orgName.includes(args.filter))
  if (cases.length === 0) {
    console.log('No sample cases defined. Add cases to SAMPLE_CASES first.')
    return
  }

  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    printUsage()
    return
  }

  if (cases.length === 0) {
    console.error(`No samples matched, filter=${args.filter || '(empty)'}`)
    process.exitCode = 1
    return
  }

  const results: Array<Record<string, unknown>> = []

  console.log(`Running ${cases.length} samples, repeat=${args.repeat}, noAI=${args.noAI ? 'true' : 'false'}`)
  console.log('')

  for (const sample of cases) {
    for (let i = 0; i < args.repeat; i += 1) {
      const startedAt = performance.now()
      const response = await analyzeRecordClassification(sample, {
        noAI: args.noAI,
        targetOptions: [...DEFAULT_TARGET_OPTIONS],
      })
      const elapsedMs = performance.now() - startedAt

      const row = {
        sample: sample.name,
        run: i + 1,
        elapsedMs,
        needAI: response.meta.needAI,
        usedModel: response.meta.usedModel,
        warnings: response.meta.warnings,
        data: response.data,
        sources: response.meta.sources,
      }
      results.push(row)

      if (!args.json) {
        console.log(`${sample.name} #${i + 1}`)
        console.log(`  Input: ${sample.city} / ${sample.orgName} / ${sample.department} / ${sample.contactTitle}`)
        console.log(`  Result: ${response.data.stakeholderType} | ${response.data.targetCategoryList} | ${response.data.adminLevel} | ${response.data.titleLevel} | ${response.data.region || '-'}`)
        console.log(`  Sources: stakeholderType=${response.meta.sources.stakeholderType}, targetCategoryList=${response.meta.sources.targetCategoryList}, adminLevel=${response.meta.sources.adminLevel}, titleLevel=${response.meta.sources.titleLevel}, region=${response.meta.sources.region}`)
        console.log(`  Eval: needAI=${response.meta.needAI}, usedModel=${response.meta.usedModel || '-'}, warnings=${response.meta.warnings.length}, elapsed=${formatMs(elapsedMs)}`)
        if (response.meta.warnings.length > 0) {
          console.log(`  Warnings: ${response.meta.warnings.join(' | ')}`)
        }
        console.log('')
      }
    }
  }

  if (args.json) {
    console.log(JSON.stringify(results, null, 2))
    return
  }

  const total = results.length
  const triggeredAI = results.filter((item) => Boolean(item.needAI)).length
  const usedAIField = results.filter((item) => {
    const sources = item.sources as Record<string, string>
    return Object.values(sources).includes('ai')
  }).length
  const avgMs = results.reduce((sum, item) => sum + Number(item.elapsedMs), 0) / total
  const maxMs = Math.max(...results.map((item) => Number(item.elapsedMs)))
  const minMs = Math.min(...results.map((item) => Number(item.elapsedMs)))

  console.log('Summary')
  console.log(`  Total runs: ${total}`)
  console.log(`  Triggered AI: ${triggeredAI}`)
  console.log(`  Used AI for at least one field: ${usedAIField}`)
  console.log(`  Average: ${formatMs(avgMs)}`)
  console.log(`  Fastest: ${formatMs(minMs)}`)
  console.log(`  Slowest: ${formatMs(maxMs)}`)
  console.log('')

  const sourceStats = new Map<string, number>()
  for (const item of results) {
    const sources = item.sources as Record<string, string>
    for (const [field, source] of Object.entries(sources)) {
      const key = `${field}:${source}`
      sourceStats.set(key, (sourceStats.get(key) || 0) + 1)
    }
  }

  console.log('Field sources')
  const sortedSourceStats = Array.from(sourceStats.entries()).sort((a, b) => a[0].localeCompare(b[0], 'en'))
  for (const [key, count] of sortedSourceStats) {
    console.log(`  ${pad(key, 24)} ${count}`)
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
