import prisma from '@/lib/prisma'

async function main() {
  try {
    const totalRecords = await prisma.prmRecord.count()
    const normalRecords = await prisma.prmRecord.count({
      where: { relationStatus: { in: ['NORMAL', 'Normal'] }, isDeleted: false }
    })
    const recordsByRegion = await prisma.prmRecord.groupBy({
      by: ['region'],
      where: { relationStatus: { in: ['NORMAL', 'Normal'] }, isDeleted: false },
      _count: true,
    })

    console.log('=== Database stats ===')
    console.log(`Total records: ${totalRecords}`)
    console.log(`NORMAL status records: ${normalRecords}`)
    console.log('\nBy region:')
    recordsByRegion.sort((a, b) => b._count - a._count).forEach(item => {
      console.log(`  ${item.region || '(Unassigned)'}: ${item._count}`)
    })
  } catch (error) {
    console.error('Query failed:', error)
  }
}

main().finally(() => process.exit(0))
