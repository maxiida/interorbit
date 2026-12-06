import { redirect } from 'next/navigation'
import { getSession } from '@/lib/auth'
import AIAnalysisPageClient from './page-client'

export default async function AIAnalysisPage() {
  const user = await getSession()
  if (!user) redirect('/login')

  return <AIAnalysisPageClient />
}
