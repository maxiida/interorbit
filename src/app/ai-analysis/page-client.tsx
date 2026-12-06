'use client'

import PlaybookWorkspace from '@/components/playbook/PlaybookWorkspace'
import { useAuth } from '@/components/AuthProvider'
import { useMockRole } from '@/components/MockRoleContext'
import { MOCK_SIM_REGION } from '@/lib/mockRole'

export default function AIAnalysisPageClient() {
  const { user } = useAuth()
  const { effectiveRole } = useMockRole()
  const role = user?.isMock ? effectiveRole : user?.role
  const ownRegion = user?.isMock ? MOCK_SIM_REGION : (user?.effectiveRegion || user?.region || '')

  return (
    <PlaybookWorkspace
      userId={user?.id || 'anon'}
      userRole={role}
      demoRecords={Boolean(user?.isMock)}
      // Region and Office accounts can only ask about their own region
      lockedRegion={role === 'REGION' || role === 'LOCAL' ? ownRegion : undefined}
    />
  )
}
