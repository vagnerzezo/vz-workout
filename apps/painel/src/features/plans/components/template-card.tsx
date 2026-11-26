import { Link, useNavigate } from 'react-router'
import { Copy } from 'lucide-react'
import { levelLabel, parseIsoDate, planGoalLabel, shortDate, studentsUsingLabel, updatedAgo, type PlanGoal, type PlanTemplateSummary } from '@workspace/core'
import { Button } from '@workspace/ui/components/button'
import { cn } from '@workspace/ui/lib/utils'
import { ResourceActionMenu } from '../../../shared/components/resource-actions'
import { PlanStatusBadge } from '../../plan-editor/components/plan-status-badge'

export const goalTone: Record<PlanGoal, string> = {
  hypertrophy: 'bg-primary/14 text-primary',
  fatLoss: 'bg-info/16 text-info',
  strength: 'bg-destructive/16 text-destructive',
  conditioning: 'bg-warning/16 text-warning',
}

type TemplateCardProps = {
  template: PlanTemplateSummary
  now: Date
  onAssign: () => void
  onDuplicate: () => void
  onArchive: () => void
  onUnarchive: () => void
  onPublish: () => void
  onUnpublish: () => void
  onDelete: () => void
}

/** Card do modelo. Desktop: números em três colunas e "Atualizada em"; celular: "atualizada há…" (canvas). */
export function TemplateCard({ template: t, now, onAssign, onDuplicate, onArchive, onUnarchive, onPublish, onUnpublish, onDelete }: TemplateCardProps) {
  const navigate = useNavigate()
  const view = `/fichas/${t.id}`
  const editor = `${view}/editar`
  const chip = 'flex h-6 items-center rounded-full px-2.5 text-[11px]'
  return (
    <article aria-labelledby={`ficha-${t.id}`} className="flex flex-col gap-3 rounded-[18px] border bg-card p-3.5 lg:gap-3.5 lg:rounded-[20px] lg:p-4.5">
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 flex-col gap-1">
          <Link id={`ficha-${t.id}`} to={view} className="rounded text-[15px] leading-[1.3] font-extrabold outline-none focus-visible:ring-3 focus-visible:ring-ring/50 lg:text-base">
            {t.name}
          </Link>
          <span className="text-xs text-muted-foreground">{t.split}</span>
        </div>
        <ResourceActionMenu
          name={t.name}
          actions={[
            { kind: 'edit', onSelect: () => navigate(editor), when: !t.archived },
            { kind: 'duplicate', onSelect: onDuplicate },
            { kind: 'publish', onSelect: onPublish, when: !t.archived && t.status === 'draft' },
            { kind: 'unpublish', onSelect: onUnpublish, when: !t.archived && t.status === 'published' },
            { kind: 'restore', onSelect: onUnarchive, when: t.archived },
            { kind: 'archive', onSelect: onArchive, when: !t.archived },
            { kind: 'delete', label: t.studentsUsing > 0 ? `Excluir — ${t.studentsUsing === 1 ? '1 aluno usa' : `${t.studentsUsing} alunos usam`}; arquive` : undefined, disabled: t.studentsUsing > 0, onSelect: onDelete },
          ]}
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        <PlanStatusBadge summary={t} compact />
        {t.hasDraft && t.status === 'published' && !t.archived && <span className={cn(chip, 'font-bold text-warning')}>alterações não publicadas</span>}
        <span className={cn(chip, 'font-extrabold', goalTone[t.goal])}>{planGoalLabel[t.goal]}</span>
        <span className={cn(chip, 'border font-bold text-foreground-2')}>{levelLabel[t.level]}</span>
        {t.atHome && <span className={cn(chip, 'border font-bold text-foreground-2')}>Em casa</span>}
      </div>

      <dl className="grid grid-cols-3 gap-2 border-t border-[#22252b] pt-3">
        <div className="flex flex-col-reverse gap-0.5">
          <dt className="text-[11px] text-muted-foreground">por semana</dt>
          <dd className="text-lg font-extrabold">{t.daysPerWeek}x</dd>
        </div>
        <div className="flex flex-col-reverse gap-0.5">
          <dt className="text-[11px] text-muted-foreground">{t.phaseCount} fases</dt>
          <dd className="text-lg font-extrabold">{t.durationWeeks} sem</dd>
        </div>
        <div className="flex flex-col-reverse gap-0.5">
          <dt className="text-[11px] text-muted-foreground">alunos usando</dt>
          <dd className="text-lg font-extrabold">{t.studentsUsing}</dd>
        </div>
      </dl>

      <div className="flex items-center gap-2">
        <span className="grow text-xs text-muted-foreground">
          <span className="lg:hidden">
            {studentsUsingLabel(t.studentsUsing)} · {updatedAgo(t.updatedAt, now)}
          </span>
          <span className="hidden lg:inline">Atualizada em {shortDate(parseIsoDate(t.updatedAt))}</span>
        </span>
        <Button variant="outline" size="sm" onClick={onDuplicate} aria-label={`Duplicar ${t.name}`} className="h-10 w-10 border-line-strong px-0 lg:h-9 lg:w-auto lg:px-3 lg:text-xs lg:font-bold">
          <Copy aria-hidden="true" className="lg:hidden" />
          <span className="hidden lg:inline">Duplicar</span>
        </Button>
        {t.archived ? (
          <Button size="sm" onClick={onUnarchive} className="h-10 px-3.5 text-[13px] font-extrabold lg:h-9 lg:px-3 lg:text-xs">
            Restaurar
          </Button>
        ) : t.status === 'draft' ? (
          <Button size="sm" onClick={onPublish} aria-label={`Publicar ${t.name}`} className="h-10 px-3.5 text-[13px] font-extrabold lg:h-9 lg:px-3 lg:text-xs">
            Publicar
          </Button>
        ) : (
          <Button size="sm" onClick={onAssign} aria-label={`Atribuir ${t.name}`} className="h-10 px-3.5 text-[13px] font-extrabold lg:h-9 lg:px-3 lg:text-xs">
            Atribuir
          </Button>
        )}
      </div>
    </article>
  )
}
