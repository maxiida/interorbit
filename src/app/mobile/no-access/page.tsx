'use client'

import { ShieldWarning } from '@phosphor-icons/react'

const pageStyles = `
html, body {
  height: 100%;
  min-height: 100%;
  width: 100%;
  margin: 0;
  overflow: hidden;
  background: var(--app-bg) !important;
}
`

export default function MobileNoAccessPage() {
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: pageStyles }} />
      <div style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '2rem',
        background: 'var(--app-bg-image), var(--app-bg)',
        color: '#e2e8f0',
        textAlign: 'center',
      }}>
        <div style={{
          width: 72,
          height: 72,
          borderRadius: '50%',
          background: 'rgba(66, 128, 255, 0.12)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: '1.5rem',
        }}>
          <ShieldWarning size={36} weight="duotone" color="#4280ff" />
        </div>
        <h1 style={{ fontSize: '1.25rem', fontWeight: 600, margin: '0 0 0.75rem' }}>
          No access yet
        </h1>
        <p style={{ fontSize: '0.9rem', color: '#94a3b8', lineHeight: 1.6, maxWidth: 320, margin: 0 }}>
          The mobile assistant is currently open to HQ and region admins only. Ask an administrator to adjust your permissions if you need it.
        </p>
      </div>
    </>
  )
}
