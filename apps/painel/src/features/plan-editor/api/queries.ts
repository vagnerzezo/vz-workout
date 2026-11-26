import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { CoachStudentPlan, Exercise, PlanTemplate, PlanTemplateSummary, PlanVersions, PublishResult, RestoreResult, StudentDetail, type PublishPlan, type WorkoutPlan } from '@workspace/core'
import { api } from '../../../shared/api/client'
import { studentPlanKey, studentProfileKeys } from '../../student-profile/api/queries'
import { planKeys } from '../../plans/api/queries'
import { refreshPortfolio } from '../../students/api/queries'

/** A biblioteca muda pouco durante a edição. */
export function useExercises() {
  return useQuery({ queryKey: ['exercises'], queryFn: () => api('/coach/exercises', z.array(Exercise)), staleTime: 5 * 60_000 })
}

export const templateKey = (id: string) => [...planKeys.all, id] as const

export function useTemplate(id: string, enabled: boolean) {
  return useQuery({ queryKey: templateKey(id), enabled, queryFn: () => api(`/coach/plans/${id}`, PlanTemplate) })
}

/** Publicar: o rascunho vira versão; com updateStudents, as cópias sem ajuste mudam (perfil e carteira recarregam). */
export function usePublishTemplate() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: PublishPlan & { id: string }) => api(`/coach/plans/${id}/publish`, PublishResult, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: planKeys.all }), qc.invalidateQueries({ queryKey: ['student'] }), refreshPortfolio(qc)]),
  })
}

/** O mesmo, para uma ficha só (o editor). */
export function usePublishPlan(id: string) {
  const m = usePublishTemplate()
  return { ...m, mutate: (body: PublishPlan, opts?: Parameters<typeof m.mutate>[1]) => m.mutate({ id, ...body }, opts) }
}

export function usePlanVersions(id: string, enabled: boolean) {
  return useQuery({ queryKey: [...templateKey(id), 'versions'], enabled, queryFn: () => api(`/coach/plans/${id}/versions`, PlanVersions) })
}

/** Voltar para uma versão: vira o rascunho (a publicada não muda). */
export function useRestoreVersion(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (version: number) => api(`/coach/plans/${id}/versions/${version}/restore`, RestoreResult, { method: 'POST' }),
    onSuccess: (r) => {
      qc.setQueryData(templateKey(id), r.template)
      return qc.invalidateQueries({ queryKey: planKeys.all, exact: true })
    },
  })
}

/** Salva o rascunho do modelo; a lista de fichas recarrega. */
export function useSaveTemplate(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (plan: WorkoutPlan) => api(`/coach/plans/${id}`, PlanTemplate, { method: 'PUT', body: JSON.stringify({ plan }) }),
    onSuccess: (saved) => {
      qc.setQueryData(templateKey(id), saved)
      return qc.invalidateQueries({ queryKey: planKeys.all, exact: true })
    },
  })
}

/** Salva a cópia do aluno: o perfil (aba Treino) e o app dele passam a mostrar a ficha nova. */
export function useSaveStudentPlan(studentId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (plan: WorkoutPlan) => {
      const res = await fetch(`/api/coach/students/${studentId}/workout-plan`, { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan }) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: studentPlanKey(studentId) }),
  })
}

export function useCreateTemplate() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api('/coach/plans', PlanTemplateSummary, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: planKeys.all, exact: true }),
  })
}

/** Ficha de um aluno (editor aberto pelo perfil): a cópia dele e o nome para o cabeçalho. */
export function useStudentSource(studentId: string | null) {
  const plan = useQuery({ queryKey: studentPlanKey(studentId ?? ''), enabled: !!studentId, queryFn: () => api(`/coach/students/${studentId}/workout-plan`, CoachStudentPlan) })
  const detail = useQuery({ queryKey: studentProfileKeys.detail(studentId ?? ''), enabled: !!studentId, queryFn: () => api(`/coach/students/${studentId}`, StudentDetail) })
  return { plan, detail }
}
