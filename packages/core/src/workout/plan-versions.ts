import type { WorkoutPlan } from '../schemas/workout'

/** O que o aluno treina: compara sem id, datas e validade (mudam entre modelo e cópia sem mudar o treino). */
const content = (p: WorkoutPlan) => JSON.stringify([p.name, p.days, p.phases, p.durationWeeks, p.currentPhaseId, p.notes])

export const sameWorkoutContent = (a: WorkoutPlan, b: WorkoutPlan) => content(a) === content(b)

/** Tira da ficha os exercícios que saíram da biblioteca (ex.: ao voltar para uma versão antiga). */
export function dropMissingExercises(plan: WorkoutPlan, known: ReadonlySet<string>): { plan: WorkoutPlan; removed: number } {
  let removed = 0
  const days = plan.days.map((d) => {
    const exercises = d.exercises.filter((e) => known.has(e.exerciseId))
    removed += d.exercises.length - exercises.length
    return { ...d, exercises }
  })
  return { plan: { ...plan, days }, removed }
}

/** "A", "A e B", "A, B e C", "A, B, C e mais 2". */
export function namesPreview(names: string[], max = 3): string {
  if (names.length <= max) return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`
  return `${names.slice(0, max).join(', ')} e mais ${names.length - max}`
}
