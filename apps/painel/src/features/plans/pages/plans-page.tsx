import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { ChevronLeft, Plus, Search } from 'lucide-react'
import { filterTemplates, levelLabel, planGoalLabel, PlanGoal, studentsUsingLabel, type PlanTemplateSummary } from '@workspace/core'
import { Button, buttonVariants } from '@workspace/ui/components/button'
import { Skeleton } from '@workspace/ui/components/skeleton'
import { cn } from '@workspace/ui/lib/utils'
import { ErrorState } from '../../../shared/components/error-state'
import { useStudents } from '../../students/api/queries'
import { useArchivePlan, useDeletePlan, useDuplicatePlan, usePlans, useUnarchivePlan, useUnpublishPlan } from '../api/queries'
import { usePublishTemplate } from '../../plan-editor/api/queries'
import { PublishDialog, publishedToast } from '../../plan-editor/components/publish-dialog'
import { AssignPlanDrawer } from '../components/assign-plan-drawer'
import { AssignedList } from '../components/assigned-list'
import { TemplateCard } from '../components/template-card'
import { planTabs, usePlanParams } from '../hooks/use-plan-params'
import { ResourceConfirmDialog } from '../../../shared/components/resource-confirm-dialog'
import { runAction } from '../../../shared/lib/run-action'

const fold = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

const chipClass = (on: boolean) =>
  cn(
    'h-8.5 shrink-0 rounded-full border px-3 text-xs font-bold whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50 lg:h-9 lg:text-[13px]',
    on ? 'border-primary bg-primary/14 text-primary' : 'border-input text-foreground-2 hover:text-foreground',
  )

/** /fichas: modelos, fichas atribuídas a alunos e arquivadas. "Atribuir" abre o painel com a lista de alunos. */
export default function PlansPage() {
  const now = new Date()
  const params = usePlanParams()
  const plans = usePlans()
  const students = useStudents()
  const duplicate = useDuplicatePlan()
  const archive = useArchivePlan()
  const unarchive = useUnarchivePlan()
  const [assigning, setAssigning] = useState<PlanTemplateSummary | null>(null)
  const [archiving, setArchiving] = useState<PlanTemplateSummary | null>(null)
  const [unpublishing, setUnpublishing] = useState<PlanTemplateSummary | null>(null)
  const [deleting, setDeleting] = useState<PlanTemplateSummary | null>(null)
  const [publishing, setPublishing] = useState<PlanTemplateSummary | null>(null)
  const unpublish = useUnpublishPlan()
  const remove = useDeletePlan()
  const publish = usePublishTemplate()

  const templates = plans.data?.templates ?? []
  const counts = {
    templates: templates.filter((t) => !t.archived).length,
    assigned: plans.data?.assigned.length ?? 0,
    archived: templates.filter((t) => t.archived).length,
  }
  const shown = filterTemplates(templates, { archived: params.tab === 'archived', query: params.query, goal: params.goal, level: params.level })
  const q = fold(params.query.trim())
  const assigned = (plans.data?.assigned ?? []).filter((a) => !q || fold(`${a.studentName} ${a.planName}`).includes(q))
  const assignToNames = params.assignTo.map((id) => students.data?.students.find((s) => s.id === id)?.fullName).filter(Boolean)

  const actions = (t: PlanTemplateSummary) => ({
    onAssign: () => setAssigning(t),
    onDuplicate: () => runAction(() => duplicate.mutateAsync(t.id), { success: `Cópia de “${t.name}” criada`, error: 'Não foi possível duplicar.' }),
    onArchive: () => setArchiving(t),
    onPublish: () => (t.studentsUsing > 0 ? setPublishing(t) : publishNow(t, false)),
    onUnpublish: () => setUnpublishing(t),
    onDelete: () => setDeleting(t),
    onUnarchive: () => runAction(() => unarchive.mutateAsync(t.id), { success: `${t.name} voltou para os modelos`, error: 'Não foi possível restaurar.' }),
  })
  function publishNow(t: PlanTemplateSummary, updateStudents: boolean) {
    publish.mutate(
      { id: t.id, updateStudents },
      {
        onSuccess: (r) => {
          setPublishing(null)
          toast.success(publishedToast(r))
        },
        onError: () => toast.error('Não foi possível publicar. Tente de novo.'),
      },
    )
  }
  const versions = Object.fromEntries(templates.map((t) => [t.id, t.version]))
  const confirmArchive = (t: PlanTemplateSummary) =>
    runAction(() => archive.mutateAsync(t.id), { success: `${t.name} foi arquivada`, error: 'Não foi possível arquivar.' }).then((ok) => ok && setArchiving(null))

  return (
    <main className="flex flex-col gap-3.5 px-4 pt-[max(16px,env(safe-area-inset-top))] pb-[calc(120px+env(safe-area-inset-bottom))] lg:gap-5 lg:px-8 lg:pt-7 lg:pb-10">
      <header className="flex flex-wrap items-center justify-between gap-2.5 lg:gap-3">
        <Link to="/" aria-label="Voltar" className="flex size-11 shrink-0 items-center justify-center rounded-full border bg-card outline-none focus-visible:ring-3 focus-visible:ring-ring/50 lg:hidden">
          <ChevronLeft aria-hidden="true" className="size-5" />
        </Link>
        <div className="flex grow flex-col gap-1">
          <h1 className="text-[22px] font-extrabold tracking-[-0.5px] lg:text-[28px]">Fichas de treino</h1>
          <span className="hidden text-[13px] text-muted-foreground lg:block">Monte um modelo uma vez e atribua a vários alunos · cada aluno recebe uma cópia que você pode ajustar</span>
        </div>
        <Link to="/fichas/nova" aria-label="Nova ficha" className={cn(buttonVariants({ size: 'icon', className: 'lg:hidden' }))}>
          <Plus aria-hidden="true" strokeWidth={2.6} className="size-5" />
        </Link>
        <div className="hidden gap-2.5 lg:flex">
          <Button variant="outline" size="lg" onClick={() => toast('Importar planilha chega em breve')} className="font-bold">
            Importar planilha
          </Button>
          <Link to="/fichas/nova" className={cn(buttonVariants({ size: 'lg' }))}>
            <Plus aria-hidden="true" strokeWidth={2.6} />
            Nova ficha
          </Link>
        </div>
      </header>

      {plans.isError ? (
        <ErrorState title="Não foi possível carregar as fichas" retrying={plans.isFetching} onRetry={() => plans.refetch()} />
      ) : (
        <>
          {/* Abas: sublinhado no desktop, segmentado no celular */}
          <div role="tablist" aria-label="Tipo de ficha" className="grid grid-cols-3 gap-1 rounded-[14px] border bg-background p-1 lg:flex lg:gap-1 lg:rounded-none lg:border-0 lg:border-b lg:border-secondary lg:p-0">
            {planTabs.map((t) => {
              const on = params.tab === t.tab
              return (
                <button
                  key={t.tab}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => params.setTab(t.tab)}
                  className={cn(
                    'flex h-10 items-center justify-center gap-1 rounded-[10px] text-[12.5px] font-extrabold outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                    'lg:-mb-px lg:h-11 lg:gap-2 lg:rounded-none lg:border-b-2 lg:bg-transparent lg:px-3.5 lg:text-sm',
                    on ? 'bg-primary text-primary-foreground lg:border-primary lg:text-foreground' : 'text-foreground-2 lg:border-transparent lg:text-muted-foreground',
                  )}
                >
                  <span className="lg:hidden">{t.label[1]}</span>
                  <span className="hidden lg:inline">{t.label[0]}</span>
                  <span className="lg:flex lg:h-5.5 lg:min-w-5.5 lg:items-center lg:justify-center lg:rounded-full lg:bg-secondary lg:px-1.5 lg:text-[11px] lg:text-foreground-2">{plans.data ? counts[t.tab] : '·'}</span>
                </button>
              )
            })}
          </div>

          <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center lg:gap-4">
            <label className="flex h-11.5 items-center gap-2.5 rounded-full border bg-card px-4 focus-within:ring-3 focus-within:ring-ring/50 lg:h-11 lg:w-90">
              <Search aria-hidden="true" className="size-4.5 text-muted-foreground" />
              <input
                type="search"
                aria-label={params.tab === 'assigned' ? 'Buscar aluno ou ficha' : 'Buscar ficha'}
                placeholder={params.tab === 'assigned' ? 'Buscar aluno ou ficha' : 'Buscar ficha'}
                value={params.query}
                onChange={(e) => params.setQuery(e.target.value)}
                className="min-w-0 grow bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </label>
            {params.tab !== 'assigned' && (
              <>
                <div role="group" aria-label="Objetivo" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:px-0">
                  <button type="button" aria-pressed={params.goal === null} onClick={() => params.setGoal(null)} className={chipClass(params.goal === null)}>
                    Todos
                  </button>
                  {PlanGoal.options.map((g) => (
                    <button key={g} type="button" aria-pressed={params.goal === g} onClick={() => params.setGoal(g)} className={chipClass(params.goal === g)}>
                      {planGoalLabel[g]}
                    </button>
                  ))}
                </div>
                <div role="group" aria-label="Nível" className="hidden flex-wrap gap-1.5 lg:flex">
                  {(Object.keys(levelLabel) as (keyof typeof levelLabel)[]).map((l) => (
                    <button key={l} type="button" aria-pressed={params.level === l} onClick={() => params.toggleLevel(l)} className={chipClass(params.level === l)}>
                      {levelLabel[l]}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          {params.assignTo.length > 0 && params.tab === 'templates' && (
            <div role="status" className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-primary bg-primary/12 px-3.5 py-2.5">
              <span className="grow text-sm font-bold">
                Escolha a ficha para {assignToNames.length === 1 ? assignToNames[0] : `${params.assignTo.length} alunos`} e toque em Atribuir
              </span>
              <Button variant="ghost" size="sm" onClick={params.clearAssignTo} className="font-bold">
                Cancelar
              </Button>
            </div>
          )}

          {!plans.data ? (
            <div aria-busy="true" aria-label="Carregando as fichas" className="grid gap-2.5 lg:grid-cols-[repeat(auto-fill,minmax(300px,1fr))] lg:gap-4">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-52 rounded-[20px]" />
              ))}
            </div>
          ) : params.tab === 'assigned' ? (
            <AssignedList items={assigned} now={now} currentVersions={versions} />
          ) : (
            <section aria-label={params.tab === 'archived' ? 'Fichas arquivadas' : 'Modelos'} className="grid gap-2.5 lg:grid-cols-[repeat(auto-fill,minmax(300px,1fr))] lg:gap-4">
              {shown.map((t) => (
                <TemplateCard key={t.id} template={t} now={now} {...actions(t)} />
              ))}
              {shown.length === 0 && <p className="rounded-[18px] border border-dashed border-line-strong p-6 text-center text-sm text-muted-foreground lg:col-span-full">Nenhuma ficha com esses filtros.</p>}
            </section>
          )}
        </>
      )}

      <ResourceConfirmDialog
        intent="archive"
        open={archiving !== null}
        title={`Arquivar ${archiving?.name ?? ''}?`}
        description={
          archiving && archiving.studentsUsing > 0
            ? `Ela sai dos modelos e não pode mais ser atribuída. Quem já usa (${studentsUsingLabel(archiving.studentsUsing)}) continua com a ficha atual. Dá para restaurar depois, na aba Arquivadas.`
            : 'Ela sai dos modelos e não pode mais ser atribuída. Dá para restaurar depois, na aba Arquivadas.'
        }
        pending={archive.isPending}
        onConfirm={() => archiving && confirmArchive(archiving)}
        onCancel={() => setArchiving(null)}
      />
      <ResourceConfirmDialog
        intent="unpublish"
        open={unpublishing !== null}
        title={`Despublicar ${unpublishing?.name ?? ''}?`}
        description="Ela volta a ser rascunho e sai do Atribuir. Quem já usa continua com a ficha atual."
        pending={unpublish.isPending}
        onConfirm={() =>
          unpublishing &&
          runAction(() => unpublish.mutateAsync(unpublishing.id), { success: `${unpublishing.name} voltou a ser rascunho`, error: 'Não foi possível despublicar.' }).then((ok) => ok && setUnpublishing(null))
        }
        onCancel={() => setUnpublishing(null)}
      />
      <ResourceConfirmDialog
        intent="delete"
        open={deleting !== null}
        title={`Excluir ${deleting?.name ?? ''}?`}
        description="A ficha e o histórico de versões somem de vez. Não dá para desfazer."
        pending={remove.isPending}
        onConfirm={() => deleting && runAction(() => remove.mutateAsync(deleting.id), { success: `${deleting.name} foi excluída`, error: 'Não foi possível excluir.' }).then((ok) => ok && setDeleting(null))}
        onCancel={() => setDeleting(null)}
      />
      {publishing && (
        <PublishDialog template={publishing} assigned={plans.data?.assigned ?? []} open pending={publish.isPending} onOpenChange={(o) => !o && setPublishing(null)} onConfirm={(update) => publishNow(publishing, update)} />
      )}
      <AssignPlanDrawer
        template={assigning}
        students={students.data?.students ?? []}
        preselected={params.assignTo}
        now={now}
        onClose={() => setAssigning(null)}
        onAssigned={params.clearAssignTo}
      />
    </main>
  )
}
