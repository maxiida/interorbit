'use client'

import type { ReactNode } from 'react'

interface SectionHeaderProps {
  title: string
  subtitle?: string
  action?: ReactNode
  border?: boolean
  emphasis?: 'eyebrow' | 'section'
}

export default function SectionHeader({
  title,
  subtitle,
  action,
  border = true,
  emphasis = 'eyebrow',
}: SectionHeaderProps) {
  const isSection = emphasis === 'section'

  return (
    <div
      style={{
        display: 'flex',
        alignItems: isSection ? 'center' : 'flex-end',
        justifyContent: 'space-between',
        paddingBottom: 12,
        borderBottom: border ? '1px solid var(--border-default)' : 'none',
        marginBottom: 18,
        gap: 12,
        flexWrap: 'wrap',
      }}
    >
      <div>
        <h2
          style={{
            margin: 0,
            fontSize: isSection ? 24 : 13,
            fontWeight: isSection ? 800 : 700,
            letterSpacing: isSection ? '-0.02em' : '0.08em',
            textTransform: isSection ? 'none' : 'uppercase',
            color: 'var(--text-primary)',
          }}
        >
          {title}
        </h2>
        {subtitle && (
          <p style={{ margin: '5px 0 0', fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>{subtitle}</p>
        )}
      </div>
      {action && <div>{action}</div>}
    </div>
  )
}
