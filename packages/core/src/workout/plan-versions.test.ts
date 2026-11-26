import { describe, expect, it } from 'vitest'
import type { PrescribedExercise, WorkoutPlan } from '../schemas/workout'
import { PlanTemplate, PublishResult } from '../schemas/plan-templates'
import { dropMissingExercises, namesPreview, sameWorkoutContent } from './plan-versions'

const item = (id: string, exerciseId = `ex_${id}`, workingSets = 3): PrescribedExercise => ({
  id,
  exerciseId,
  warmupSets: 0,
  prepSets: 0,
  workingSets,
  reps: '8–12',
  restSeconds: 90,
  technique: null,
})

const plan = (over: Partial<WorkoutPlan> = {}): WorkoutPlan => ({
  id: 'tpl_x',
  name: 'Ficha X',
  days: [
    { id: 'a', letter: 'A', name: 'Push', weekday: 1, focus: [], exercises: [item('1'), item('2')] },
    { id: 'b', letter: 'B', name: 'Pull', weekday: 3, focus: [], exercises: [item('3')] },
  ],
  phases: [{ id: 'accumulation', weeks: [1, 4], setMultiplier: 1, rir: 2 }],
  currentPhaseId: 'accumulation',
  startsOn: '2026-10-01',
  durationWeeks: 8,
  updatedAt: '2026-10-10',
  validUntil: '2026-11-30',
  notes: [],
  ...over,
})

describe('sameWorkoutContent', () => {
  it('ignora id, datas de atualização e validade', () => {
    expect(sameWorkoutContent(plan(), plan({ id: 'stu_1', updatedAt: '2026-10-21', validUntil: '2027-01-01', startsOn: '2026-11-01' }))).toBe(true)
  })

  it('muda quando as séries de um item mudam', () => {
    const other = plan()
    other.days[0]!.exercises[1] = item('2', 'ex_2', 4)
    expect(sameWorkoutContent(plan(), other)).toBe(false)
  })
})

describe('dropMissingExercises', () => {
  it('remove só os itens cujo exercício não existe mais', () => {
    const known = new Set(['ex_1', 'ex_3'])
    const { plan: next, removed } = dropMissingExercises(plan(), known)
    expect(removed).toBe(1)
    expect(next.days[0]!.exercises.map((e) => e.id)).toEqual(['1'])
    expect(next.days[1]!.exercises.map((e) => e.id)).toEqual(['3'])
  })
})

describe('namesPreview', () => {
  it('um, dois e muitos nomes', () => {
    expect(namesPreview(['Renato Alves'])).toBe('Renato Alves')
    expect(namesPreview(['A', 'B'])).toBe('A e B')
    expect(namesPreview(['A', 'B', 'C'])).toBe('A, B e C')
    expect(namesPreview(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C e mais 2')
  })
})

describe('schemas', () => {
  const summary = { id: 'tpl_x', name: 'Ficha X', split: 'AB', goal: 'hypertrophy', level: 'beginner', atHome: false, daysPerWeek: 2, durationWeeks: 8, phaseCount: 1, studentsUsing: 0, updatedAt: '2026-10-10', archived: false, status: 'published', version: 2, hasDraft: false }

  it('PlanTemplate traz publicada e rascunho', () => {
    expect(PlanTemplate.parse({ summary, published: plan(), draft: null }).summary.version).toBe(2)
  })

  it('PublishResult lista os alunos pulados', () => {
    const r = PublishResult.parse({ summary, updated: 3, skipped: [{ studentId: 'stu_renato', studentName: 'Renato Alves' }] })
    expect(r.skipped).toHaveLength(1)
  })
})
