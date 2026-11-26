import type { WorkoutPlan } from '@workspace/core'
import { db } from './db'
import { renatoMe } from './fixtures/renato'
import { renatoPlan } from './fixtures/renato-plan'
import { originPlan } from './handlers/coach-plans'

/** Ficha do aluno no painel: a cópia gravada, a da versão de origem (fixture) ou, para o Renato, a dele. */
export const coachPlan = (studentId: string): WorkoutPlan => db.coach.plans[studentId] ?? originPlan(studentId) ?? renatoPlan

/** Cópia do aluno para editar (o modelo não muda). */
export function editablePlan(studentId: string): WorkoutPlan {
  db.coach.plans[studentId] ??= structuredClone(coachPlan(studentId))
  return db.coach.plans[studentId]
}

export const hiddenDays = (studentId: string) => db.coach.hiddenDays[studentId] ?? []

/** O que o app do Renato mostra: a ficha do painel, sem os treinos que o treinador deixou como rascunho. */
export function appPlan(): WorkoutPlan {
  const plan = coachPlan(renatoMe.id)
  const hidden = hiddenDays(renatoMe.id)
  return { ...plan, days: plan.days.filter((d) => !hidden.includes(d.id)) }
}
