import type { Metadata, Viewport } from 'next'
import MobileAssistant from './MobileAssistant'

const mobileAssistantPageStyles = `
html,
body {
  height: 100%;
  min-height: 100%;
  width: 100%;
  margin: 0;
  overflow: hidden;
  background: var(--app-bg) !important;
  overscroll-behavior: none;
}
body {
  touch-action: manipulation;
}
`

export const metadata: Metadata = {
  title: 'Orbit',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Orbit',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  colorScheme: 'dark',
  interactiveWidget: 'resizes-visual',
  themeColor: '#020711',
}

export default function MobileAssistantPage() {
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: mobileAssistantPageStyles }} />
      <MobileAssistant />
    </>
  )
}
