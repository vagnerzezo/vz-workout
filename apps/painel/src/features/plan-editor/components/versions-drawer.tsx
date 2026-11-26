import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { shortDate } from '@workspace/core'
import { Button } from '@workspace/ui/components/button'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@workspace/ui/components/drawer'
import { ResourceConfirmDialog } from '../../../shared/components/resource-confirm-dialog'
import { usePlanVersions, useRestoreVersion } from '../api/queries'

type VersionsDrawerProps = { templateId: string; open: boolean; onOpenChange: (open: boolean) => void; current: number | null; hasDraft: boolean }

const removedText = (n: number) => (n === 1 ? '1 exercício foi excluído da biblioteca e saiu do rascunho.' : `${n} exercícios foram excluídos da biblioteca e saíram do rascunho.`)

/** Histórico de versões publicadas. "Voltar" põe a versão no rascunho e abre o editor (a publicada não muda). */
export function VersionsDrawer({ templateId, open, onOpenChange, current, hasDraft }: VersionsDrawerProps) {
  const navigate = useNavigate()
  const versions = usePlanVersions(templateId, open)
  const restore = useRestoreVersion(templateId)
  const [confirming, setConfirming] = useState<number | null>(null)

  const run = (version: number) =>
    restore.mutate(version, {
      onSuccess: (r) => {
        setConfirming(null)
        onOpenChange(false)
        toast.success(`Rascunho com o conteúdo da v${version}${r.removedExercises > 0 ? `. ${removedText(r.removedExercises)}` : ''}`)
        navigate(`/fichas/${templateId}/editar`)
      },
      onError: () => toast.error('Não foi possível voltar para essa versão. Tente de novo.'),
    })

  return (
    <>
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent className="mx-auto max-w-[560px] rounded-t-[26px] pb-[env(safe-area-inset-bottom)]">
          <DrawerHeader className="gap-0.5 pt-5 group-data-[swipe-axis=y]/drawer-popup:text-left">
            <DrawerTitle className="text-[17px] font-extrabold">Histórico de versões</DrawerTitle>
            <DrawerDescription className="text-xs">Voltar para uma versão cria um rascunho com ela; os alunos só recebem ao publicar.</DrawerDescription>
          </DrawerHeader>
          <ul aria-label="Versões publicadas" className="flex flex-col gap-2 overflow-y-auto px-4 pt-3 pb-5">
            {versions.data?.map((v) => (
              <li key={v.version} className="flex items-center gap-3 rounded-2xl border bg-card px-3.5 py-3">
                <span className="flex grow flex-col gap-0.5">
                  <span className="text-sm font-extrabold">
                    v{v.version}
                    {v.version === current && <span className="ml-2 text-xs font-bold text-primary">atual</span>}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {shortDate(new Date(v.publishedAt))} · {v.days === 1 ? '1 treino' : `${v.days} treinos`}
                  </span>
                </span>
                {v.version !== current && (
                  <Button variant="outline" size="sm" disabled={restore.isPending} onClick={() => (hasDraft ? setConfirming(v.version) : run(v.version))} className="font-bold">
                    Voltar para esta versão
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </DrawerContent>
      </Drawer>
      <ResourceConfirmDialog
        intent="restore"
        open={confirming !== null}
        title={`Voltar para a v${confirming ?? ''}?`}
        description="O rascunho atual será substituído pelo conteúdo dessa versão. A versão publicada continua valendo até você publicar de novo."
        actionLabel={`Voltar para a v${confirming ?? ''}`}
        pendingLabel="Voltando…"
        pending={restore.isPending}
        onConfirm={() => confirming !== null && run(confirming)}
        onCancel={() => setConfirming(null)}
      />
    </>
  )
}
