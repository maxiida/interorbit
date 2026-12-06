'use client'

import { useRouter, usePathname } from 'next/navigation'
import { useEffect, useMemo } from 'react'
import { useAuth } from '@/components/AuthProvider'
import Watermark from '@/components/Watermark'

function formatDate(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

export default function MobileLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const { user, loading } = useAuth()
  const router = useRouter()
  const pathname = usePathname()

  const watermarkLines = useMemo(() => {
    if (!user) return []
    return [
      `${user.displayName} @Interorbit`,
      `${user.id} ${formatDate(new Date())}`,
    ]
  }, [user])

  useEffect(() => {
    if (loading || !user) return
    if (user.role === 'LOCAL' && pathname !== '/mobile/no-access') {
      router.replace('/mobile/no-access')
    }
  }, [user, loading, pathname, router])

  if (loading) return null
  if (user?.role === 'LOCAL' && pathname !== '/mobile/no-access') return null

  return (
    <>
      {children}
      <Watermark lines={watermarkLines} />
    </>
  )
}
