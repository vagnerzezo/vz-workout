import type { PlanTemplateSummary } from '@workspace/core'
import { cn } from '@workspace/ui/lib/utils'

/** Arquivada, Rascunho ou "v3 · Publicada" (compacto no card: "v3"). */
export function PlanStatusBadge({ summary: t, compact = false, className }: { summary: PlanTemplateSummary; compact?: boolean; className?: string }) {
  const [label, tone] = t.archived
    ? ['Arquivada', 'bg-secondary text-muted-foreground']
    : t.status === 'draft'
      ? ['Rascunho', 'bg-warning/16 text-warning']
      : [compact ? `v${t.version}` : `v${t.version} · Publicada`, 'bg-primary/12 text-primary']
  return <span className={cn('flex h-6 items-center rounded-full px-2.5 text-[11px] font-extrabold whitespace-nowrap', tone, className)}>{label}</span>
}
