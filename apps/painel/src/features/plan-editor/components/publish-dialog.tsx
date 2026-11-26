import { useState } from 'react'
import { namesPreview, type AssignedPlan, type PlanTemplateSummary, type PublishResult } from '@workspace/core'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@workspace/ui/components/alert-dialog'
import { Checkbox } from '@workspace/ui/components/checkbox'

type PublishDialogProps = {
  template: PlanTemplateSummary
  assigned: AssignedPlan[]
  open: boolean
  pending: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: (updateStudents: boolean) => void
}

/** Versão que sai ao publicar: a próxima se há rascunho; despublicada sem mudança volta com a mesma. */
export const nextVersion = (t: PlanTemplateSummary) => (t.hasDraft || t.version === null ? (t.version ?? 0) + 1 : t.version)

export const publishedToast = (r: PublishResult) =>
  `Ficha publicada (v${r.summary.version})${r.updated > 0 ? ` · ${r.updated === 1 ? '1 aluno atualizado' : `${r.updated} alunos atualizados`}` : ''}`

/** "Publicar v4?" com a opção de atualizar quem usa; quem tem ajuste próprio fica de fora, com aviso. */
export function PublishDialog({ template: t, assigned, open, pending, onOpenChange, onConfirm }: PublishDialogProps) {
  const [update, setUpdate] = useState(true)
  const users = assigned.filter((a) => a.templateId === t.id)
  const custom = users.filter((a) => a.customized)
  const plain = users.length - custom.length
  const one = custom.length === 1
  const updateLabel = `Atualizar também a ficha ${plain === 1 ? 'do 1 aluno que usa' : `dos ${plain} alunos que usam`}`
  return (
    <AlertDialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg font-extrabold">
            Publicar v{nextVersion(t)} de {t.name}?
          </AlertDialogTitle>
          <AlertDialogDescription>Novas atribuições já recebem esta versão.</AlertDialogDescription>
        </AlertDialogHeader>
        {plain > 0 && (
          <label className="flex items-start gap-3 rounded-2xl border bg-card px-3.5 py-3 text-sm font-bold">
            <Checkbox checked={update} onCheckedChange={(v) => setUpdate(v === true)} aria-label={updateLabel} />
            <span aria-hidden="true">{updateLabel}</span>
          </label>
        )}
        {custom.length > 0 && (
          <p className="text-[13px] text-muted-foreground">
            {one ? '1 aluno tem' : `${custom.length} alunos têm`} ajuste próprio e continua{one ? '' : 'm'} como est{one ? 'á' : 'ão'}: {namesPreview(custom.map((c) => c.studentName))}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={() => onConfirm(plain > 0 && update)} disabled={pending}>
            {pending ? 'Publicando…' : 'Publicar'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
