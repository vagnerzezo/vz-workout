import { useState } from 'react'
import { useNavigate } from 'react-router'
import { studentsUsingLabel, type PlanTemplateSummary } from '@workspace/core'
import { ResourceActionMenu } from '../../../shared/components/resource-actions'
import { ResourceConfirmDialog } from '../../../shared/components/resource-confirm-dialog'
import { runAction } from '../../../shared/lib/run-action'
import { toast } from 'sonner'
import { useArchivePlan, useDeletePlan, useDuplicatePlan, usePlans, useUnarchivePlan, useUnpublishPlan } from '../../plans/api/queries'
import { usePublishTemplate } from '../api/queries'
import { PublishDialog, publishedToast } from './publish-dialog'
import { VersionsDrawer } from './versions-drawer'

type Confirm = 'archive' | 'unpublish' | 'delete' | 'publish' | null

/** Menu ⋯ da ficha no modo leitura: publicar, histórico, despublicar, duplicar, arquivar/restaurar e excluir (só sem alunos). */
export function PlanViewActions({ summary: t, extra = [] }: { summary: PlanTemplateSummary; extra?: Parameters<typeof ResourceActionMenu>[0]['actions'] }) {
  const navigate = useNavigate()
  const [history, setHistory] = useState(false)
  const [confirm, setConfirm] = useState<Confirm>(null)
  const duplicate = useDuplicatePlan()
  const archive = useArchivePlan()
  const unarchive = useUnarchivePlan()
  const unpublish = useUnpublishPlan()
  const remove = useDeletePlan()
  const publish = usePublishTemplate()
  const plans = usePlans()
  const publishNow = (updateStudents: boolean) =>
    publish.mutate(
      { id: t.id, updateStudents },
      {
        onSuccess: (r) => {
          setConfirm(null)
          toast.success(publishedToast(r))
        },
        onError: () => toast.error('Não foi possível publicar. Tente de novo.'),
      },
    )
  const inUse = t.studentsUsing > 0
  const close = (ok: boolean) => ok && setConfirm(null)

  return (
    <>
      <ResourceActionMenu
        name={t.name}
        triggerSize="icon"
        triggerClassName="shrink-0 rounded-full border-input"
        actions={[
          ...extra,
          { kind: 'publish', onSelect: () => (t.studentsUsing > 0 ? setConfirm('publish') : publishNow(false)), when: !t.archived && (t.hasDraft || t.status === 'draft') },
          { kind: 'history', onSelect: () => setHistory(true), when: !t.archived && t.version !== null },
          { kind: 'unpublish', onSelect: () => setConfirm('unpublish'), when: !t.archived && t.status === 'published' },
          { kind: 'duplicate', onSelect: () => void runAction(() => duplicate.mutateAsync(t.id).then((c) => navigate(`/fichas/${c.id}/editar`)), { success: `Cópia de “${t.name}” criada`, error: 'Não foi possível duplicar.' }) },
          { kind: 'restore', onSelect: () => void runAction(() => unarchive.mutateAsync(t.id), { success: `${t.name} voltou para os modelos`, error: 'Não foi possível restaurar.' }), when: t.archived },
          { kind: 'archive', onSelect: () => setConfirm('archive'), when: !t.archived },
          { kind: 'delete', label: inUse ? `Excluir — ${t.studentsUsing === 1 ? '1 aluno usa' : `${t.studentsUsing} alunos usam`}; arquive` : undefined, disabled: inUse, onSelect: () => setConfirm('delete') },
        ]}
      />
      {confirm === 'publish' && <PublishDialog template={t} assigned={plans.data?.assigned ?? []} open pending={publish.isPending} onOpenChange={(o) => !o && setConfirm(null)} onConfirm={publishNow} />}
      <VersionsDrawer templateId={t.id} open={history} onOpenChange={setHistory} current={t.version} hasDraft={t.hasDraft} />
      <ResourceConfirmDialog
        intent="unpublish"
        open={confirm === 'unpublish'}
        title={`Despublicar ${t.name}?`}
        description="Ela volta a ser rascunho e sai do Atribuir. Quem já usa continua com a ficha atual."
        pending={unpublish.isPending}
        onConfirm={() => void runAction(() => unpublish.mutateAsync(t.id), { success: `${t.name} voltou a ser rascunho`, error: 'Não foi possível despublicar.' }).then(close)}
        onCancel={() => setConfirm(null)}
      />
      <ResourceConfirmDialog
        intent="archive"
        open={confirm === 'archive'}
        title={`Arquivar ${t.name}?`}
        description={inUse ? `Ela sai dos modelos e não pode mais ser atribuída. Quem já usa (${studentsUsingLabel(t.studentsUsing)}) continua com a ficha atual. Dá para restaurar depois, na aba Arquivadas.` : 'Ela sai dos modelos e não pode mais ser atribuída. Dá para restaurar depois, na aba Arquivadas.'}
        pending={archive.isPending}
        onConfirm={() => void runAction(() => archive.mutateAsync(t.id), { success: `${t.name} foi arquivada`, error: 'Não foi possível arquivar.' }).then(close)}
        onCancel={() => setConfirm(null)}
      />
      <ResourceConfirmDialog
        intent="delete"
        open={confirm === 'delete'}
        title={`Excluir ${t.name}?`}
        description="A ficha e o histórico de versões somem de vez. Não dá para desfazer."
        pending={remove.isPending}
        onConfirm={() =>
          void runAction(() => remove.mutateAsync(t.id), { success: `${t.name} foi excluída`, error: 'Não foi possível excluir.' }).then((ok) => {
            if (ok) navigate('/fichas', { replace: true })
          })
        }
        onCancel={() => setConfirm(null)}
      />
    </>
  )
}
