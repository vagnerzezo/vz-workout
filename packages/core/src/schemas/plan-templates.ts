import { z } from 'zod'
import { Experience } from './auth'
import { WorkoutPlan } from './workout'

export const PlanStatus = z.enum(['draft', 'published'])
export type PlanStatus = z.infer<typeof PlanStatus>

export const PlanGoal = z.enum(['hypertrophy', 'fatLoss', 'strength', 'conditioning'])
export type PlanGoal = z.infer<typeof PlanGoal>

/** Card da lista de fichas: um modelo que o treinador atribui a vários alunos. */
export const PlanTemplateSummary = z.object({
  id: z.string(),
  name: z.string(),
  split: z.string(), // "ABCDE · Push, Pull, Legs, Upper, Lower"
  goal: PlanGoal,
  level: Experience,
  atHome: z.boolean(),
  daysPerWeek: z.number().int().min(1).max(7),
  durationWeeks: z.number().int().positive(),
  phaseCount: z.number().int().min(1),
  studentsUsing: z.number().int().min(0),
  updatedAt: z.iso.date(),
  archived: z.boolean(),
  status: PlanStatus, // rascunho (nunca publicada ou despublicada) ou publicada
  version: z.number().int().min(1).nullable(), // última versão publicada; null = nunca publicada
  hasDraft: z.boolean(), // há rascunho diferente da publicada
})
export type PlanTemplateSummary = z.infer<typeof PlanTemplateSummary>

/** Aba "Atribuídas a alunos": a cópia de cada aluno, que pode ser ajustada sem mudar o modelo. */
export const AssignedPlan = z.object({
  studentId: z.string(),
  studentName: z.string(),
  planName: z.string(),
  templateId: z.string().nullable(), // null = montada do zero para o aluno
  validUntil: z.iso.date(),
  version: z.number().int().min(1).nullable(), // versão do modelo que o aluno tem
  customized: z.boolean(), // a ficha do aluno foi ajustada: publicar não atualiza
})
export type AssignedPlan = z.infer<typeof AssignedPlan>

/** GET /coach/plans */
export const CoachPlans = z.object({
  templates: z.array(PlanTemplateSummary),
  assigned: z.array(AssignedPlan),
})
export type CoachPlans = z.infer<typeof CoachPlans>

/** POST /coach/plans/:id/assign */
export const AssignPlan = z.object({
  studentIds: z.array(z.string()).min(1),
  startsOn: z.iso.date(),
})
export type AssignPlan = z.infer<typeof AssignPlan>

/** GET /coach/plans/:id e resposta do PUT: a publicada e o rascunho (pelo menos um existe). */
export const PlanTemplate = z.object({ summary: PlanTemplateSummary, published: WorkoutPlan.nullable(), draft: WorkoutPlan.nullable() })
export type PlanTemplate = z.infer<typeof PlanTemplate>

/** GET /coach/plans/:id/versions (mais recente primeiro) */
export const PlanVersion = z.object({ version: z.number().int().min(1), publishedAt: z.iso.datetime(), name: z.string(), days: z.number().int().min(1) })
export type PlanVersion = z.infer<typeof PlanVersion>
export const PlanVersions = z.array(PlanVersion)
export type PlanVersions = z.infer<typeof PlanVersions>

/** POST /coach/plans/:id/publish */
export const PublishPlan = z.object({ updateStudents: z.boolean() })
export type PublishPlan = z.infer<typeof PublishPlan>

export const PublishResult = z.object({
  summary: PlanTemplateSummary,
  updated: z.number().int().min(0),
  skipped: z.array(z.object({ studentId: z.string(), studentName: z.string() })), // com ajuste próprio
})
export type PublishResult = z.infer<typeof PublishResult>

/** POST /coach/plans/:id/versions/:n/restore */
export const RestoreResult = z.object({ template: PlanTemplate, removedExercises: z.number().int().min(0) })
export type RestoreResult = z.infer<typeof RestoreResult>
