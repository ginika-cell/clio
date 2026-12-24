import React from 'react'
import { VisualMetric } from '../../types/paper'

interface VisualMetricPlotProps {
  metrics: VisualMetric[]
  compact?: boolean
  variant?: 'obsidian' | 'parchment' | 'adaptive'
}

export const VisualMetricPlot: React.FC<VisualMetricPlotProps> = ({
  metrics,
  compact = false,
  variant = 'adaptive',
}) => {
  if (!metrics.length) return null

  const isParchment = variant === 'parchment'
  const isAdaptive = variant === 'adaptive'

  return (
    <div
      className={`rounded-xl border ${compact ? 'px-3.5 py-2.5' : 'px-4 py-3'} ${
        isParchment
          ? 'bg-[#171310]/[0.045] border-[#171310]/15'
          : isAdaptive
            ? 'bg-[var(--clio-surface-hover)] border-[var(--clio-border)]'
            : 'bg-white/[0.02] border-white/[0.07]'
      }`}
    >
      <div className="flex items-center justify-between mb-2">
        <span
          className={`font-mono text-[10px] tracking-[0.12em] ${
            isParchment
              ? 'text-[#5C4936]'
              : isAdaptive
                ? 'text-[var(--clio-muted)]'
                : 'text-[#F4EFE6]/45'
          }`}
        >
          Effect Estimate · 95% CI
        </span>
        <span
          className={`font-mono text-[10px] ${
            isParchment
              ? 'text-[#5C4936]/75'
              : isAdaptive
                ? 'text-[var(--clio-subtle)]'
                : 'text-[#F4EFE6]/35'
          }`}
        >
          ← Favors Tx | Null 1.0 →
        </span>
      </div>

      <div className="space-y-2.5">
        {metrics.map((m, idx) => {
          const accent = isParchment
            ? m.favorsTreatment
              ? '#1D6A60'
              : '#9E1832'
            : isAdaptive
              ? m.favorsTreatment
                ? 'var(--clio-verdigris)'
                : 'var(--clio-crimson-bright)'
              : m.favorsTreatment
                ? '#4CC3B3'
                : '#DF3655'

          return (
            <div key={`${m.label}-${idx}`} className="grid grid-cols-12 items-center gap-2">
              <div
                className={`col-span-4 truncate text-xs font-medium ${
                  isParchment
                    ? 'text-[#1E1813]'
                    : isAdaptive
                      ? 'text-[var(--clio-fg)]'
                      : 'text-[#F4EFE6]/80'
                }`}
              >
                {m.label}
              </div>

              <div className="col-span-5 relative h-5 flex items-center">
                <div
                  className={`w-full h-px ${
                    isParchment
                      ? 'bg-[#171310]/20'
                      : isAdaptive
                        ? 'bg-[var(--clio-border)]'
                        : 'bg-white/[0.09]'
                  }`}
                />
                <div
                  className={`absolute top-0.5 bottom-0.5 w-px border-l border-dashed ${
                    isParchment
                      ? 'border-[#171310]/35'
                      : isAdaptive
                        ? 'border-[var(--clio-subtle)]'
                        : 'border-white/25'
                  }`}
                  style={{ left: '50%' }}
                />
                <div
                  className="absolute h-[1.75px] rounded-full transition-all duration-500"
                  style={{
                    left: `${m.ciLow}%`,
                    width: `${Math.max(4, m.ciHigh - m.ciLow)}%`,
                    backgroundColor: accent,
                    opacity: 0.82,
                  }}
                />
                <div
                  className="absolute w-px h-2"
                  style={{ left: `${m.ciLow}%`, backgroundColor: accent }}
                />
                <div
                  className="absolute w-px h-2"
                  style={{ left: `${m.ciHigh}%`, backgroundColor: accent }}
                />
                <div
                  className="absolute w-2.5 h-2.5 rotate-45 -translate-x-1/2 transition-all duration-500"
                  style={{
                    left: `${m.effectPosition}%`,
                    backgroundColor: accent,
                  }}
                />
              </div>

              <div className="col-span-3 text-right font-mono text-[11px] whitespace-nowrap">
                <span className="font-medium" style={{ color: accent }}>
                  {m.value}
                </span>
                {m.pValue && (
                  <span
                    className={`ml-1.5 text-[10px] hidden sm:inline ${
                      isParchment
                        ? 'text-[#5C4936]/80'
                        : isAdaptive
                          ? 'text-[var(--clio-subtle)]'
                          : 'text-[#F4EFE6]/40'
                    }`}
                  >
                    {m.pValue}
                  </span>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
