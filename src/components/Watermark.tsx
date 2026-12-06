'use client'

import { useEffect, useRef } from 'react'

interface WatermarkProps {
  lines: string[]
  fontSize?: number
  color?: string
  rotate?: number
  gapX?: number
  gapY?: number
}

export default function Watermark({
  lines,
  fontSize = 14,
  color = 'rgba(150,150,150,0.12)',
  rotate = -22,
  gapX = 80,
  gapY = 60,
}: WatermarkProps) {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const validLines = lines.filter(Boolean)
    if (!validLines.length) return

    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = window.devicePixelRatio || 1
    const font = `${fontSize}px -apple-system, "Helvetica Neue", sans-serif`
    ctx.font = `${fontSize * dpr}px -apple-system, "Helvetica Neue", sans-serif`

    const maxTextWidth = Math.max(...validLines.map(l => ctx.measureText(l).width)) / dpr
    const lineHeight = fontSize * 1.5
    const blockHeight = lineHeight * validLines.length

    const cellW = maxTextWidth + gapX
    const cellH = blockHeight + gapY

    canvas.width = cellW * dpr
    canvas.height = cellH * dpr
    ctx.scale(dpr, dpr)

    ctx.translate(cellW / 2, cellH / 2)
    ctx.rotate((rotate * Math.PI) / 180)
    ctx.font = font
    ctx.fillStyle = color
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    const startY = -((validLines.length - 1) * lineHeight) / 2
    validLines.forEach((line, i) => {
      ctx.fillText(line, 0, startY + i * lineHeight)
    })

    const url = canvas.toDataURL('image/png')
    const el = containerRef.current
    if (el) {
      el.style.backgroundImage = `url(${url})`
      el.style.backgroundSize = `${cellW}px ${cellH}px`
    }
  }, [lines, fontSize, color, rotate, gapX, gapY])

  if (!lines.some(Boolean)) return null

  return (
    <div
      ref={containerRef}
      style={{
        position: 'fixed',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 9999,
        backgroundRepeat: 'repeat',
      }}
    />
  )
}
