import { describe, expect, it } from 'vitest'
import type { CoachPlans, PlanTemplate, PlanTemplateSummary, PlanVersions, PublishResult, RestoreResult, WorkoutPlan } from '@workspace/core'

// A API simulada das fichas (MSW), chamada direto: o db volta ao fixture a cada teste (src/test/setup.ts).

async function call<T = unknown>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const res = await fetch(`/api${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  const text = await res.text()
  return { status: res.status, data: (text ? JSON.parse(text) : null) as T }
}

const list = async () => (await call<CoachPlans>('GET', '/coach/plans')).data
const summaryOf = async (id: string) => (await list()).templates.find((t) => t.id === id)
const template = async (id: string) => (await call<PlanTemplate>('GET', `/coach/plans/${id}`)).data

/** Uma série a mais no primeiro exercício do primeiro dia. */
function oneMoreSet(plan: WorkoutPlan): WorkoutPlan {
  const next = structuredClone(plan)
  next.days[0]!.exercises[0]!.workingSets += 1
  return next
}

const firstSets = (plan: WorkoutPlan | null) => plan?.days[0]?.exercises[0]?.workingSets

describe('API de fichas: ciclo de vida do modelo', () => {
  it('fixture: modelos ativos e arquivados começam publicados em v1, sem rascunho', async () => {
    const { templates } = await list()
    const ppl = templates.find((t) => t.id === 'tpl_ppl')!
    expect(ppl).toMatchObject({ status: 'published', version: 1, hasDraft: false })
    const archived = templates.filter((t) => t.archived)
    expect(archived).toHaveLength(5)
    expect(archived.every((t) => t.status === 'published' && t.version === 1)).toBe(true)
    const t = await template('tpl_ppl')
    expect(t.published).not.toBeNull()
    expect(t.draft).toBeNull()
  })

  it('salvar grava só o rascunho; a publicada não muda', async () => {
    const before = await template('tpl_ppl')
    const put = await call<PlanTemplate>('PUT', '/coach/plans/tpl_ppl', { plan: oneMoreSet(before.published!) })
    expect(put.status).toBe(200)
    const after = await template('tpl_ppl')
    expect(firstSets(after.published)).toBe(firstSets(before.published))
    expect(firstSets(after.draft)).toBe(firstSets(before.published)! + 1)
    expect(after.summary).toMatchObject({ status: 'published', version: 1, hasDraft: true })
  })

  it('salvar sem mudança real não deixa rascunho', async () => {
    const before = await template('tpl_ppl')
    await call('PUT', '/coach/plans/tpl_ppl', { plan: oneMoreSet(before.published!) })
    await call('PUT', '/coach/plans/tpl_ppl', { plan: { ...before.published!, updatedAt: '2026-10-21' } })
    const after = await template('tpl_ppl')
    expect(after.draft).toBeNull()
    expect(after.summary.hasDraft).toBe(false)
  })

  it('publicar cria a v2 a partir do rascunho e entra no histórico', async () => {
    const before = await template('tpl_ppl')
    await call('PUT', '/coach/plans/tpl_ppl', { plan: oneMoreSet(before.published!) })
    const pub = await call<{ summary: PlanTemplateSummary }>('POST', '/coach/plans/tpl_ppl/publish', { updateStudents: false })
    expect(pub.status).toBe(200)
    expect(pub.data.summary).toMatchObject({ version: 2, hasDraft: false, status: 'published' })
    const after = await template('tpl_ppl')
    expect(after.draft).toBeNull()
    expect(firstSets(after.published)).toBe(firstSets(before.published)! + 1)
    const versions = (await call<PlanVersions>('GET', '/coach/plans/tpl_ppl/versions')).data
    expect(versions.map((v) => v.version)).toEqual([2, 1])
    expect(versions[0]!.days).toBe(5)
  })

  it('publicar sem rascunho, já publicada, é recusado', async () => {
    expect((await call('POST', '/coach/plans/tpl_ppl/publish', { updateStudents: false })).status).toBe(409)
  })

  it('despublicar e publicar de novo sem mudança mantém o número da versão', async () => {
    expect((await call('POST', '/coach/plans/tpl_ppl/unpublish')).status).toBe(204)
    expect(await summaryOf('tpl_ppl')).toMatchObject({ status: 'draft', version: 1 })
    const pub = await call<{ summary: PlanTemplateSummary }>('POST', '/coach/plans/tpl_ppl/publish', { updateStudents: false })
    expect(pub.data.summary).toMatchObject({ status: 'published', version: 1 })
    expect((await call<PlanVersions>('GET', '/coach/plans/tpl_ppl/versions')).data).toHaveLength(1)
  })

  it('voltar para a v1 cria rascunho com o conteúdo dela; a publicada continua a v2', async () => {
    const v1 = (await template('tpl_ppl')).published!
    await call('PUT', '/coach/plans/tpl_ppl', { plan: oneMoreSet(v1) })
    await call('POST', '/coach/plans/tpl_ppl/publish', { updateStudents: false })
    const r = await call<RestoreResult>('POST', '/coach/plans/tpl_ppl/versions/1/restore')
    expect(r.status).toBe(200)
    expect(r.data.removedExercises).toBe(0)
    expect(firstSets(r.data.template.draft)).toBe(firstSets(v1))
    expect(firstSets(r.data.template.published)).toBe(firstSets(v1)! + 1)
    expect(r.data.template.summary).toMatchObject({ version: 2, hasDraft: true })
  })

  it('voltar para versão com exercício já excluído tira o item do rascunho', async () => {
    const ex = (await call<{ id: string }>('POST', '/coach/library/exercises', { name: 'Remada teste', primary: 'lats', secondary: [], equipment: 'Halter', steps: [], videoName: null, youtubeUrl: '' })).data
    const v1 = (await template('tpl_home')).published!
    const withEx = structuredClone(v1)
    withEx.days[0]!.exercises.push({ ...withEx.days[0]!.exercises[0]!, id: 'novo_1', exerciseId: ex.id })
    await call('PUT', '/coach/plans/tpl_home', { plan: withEx })
    await call('POST', '/coach/plans/tpl_home/publish', { updateStudents: false }) // v2 com o exercício
    await call('PUT', '/coach/plans/tpl_home', { plan: oneMoreSet(v1) })
    await call('POST', '/coach/plans/tpl_home/publish', { updateStudents: false }) // v3 sem ele
    expect((await call('DELETE', `/coach/library/exercises/${ex.id}`)).status).toBe(204) // versão antiga não bloqueia
    const r = await call<RestoreResult>('POST', '/coach/plans/tpl_home/versions/2/restore')
    expect(r.data.removedExercises).toBe(1)
    expect(r.data.template.draft!.days[0]!.exercises.some((e) => e.exerciseId === ex.id)).toBe(false)
  })

  it('arquivada é só leitura', async () => {
    const plan = (await template('tpl_old_ppl')).published!
    expect((await call('PUT', '/coach/plans/tpl_old_ppl', { plan: oneMoreSet(plan) })).status).toBe(409)
    expect((await call('POST', '/coach/plans/tpl_old_ppl/publish', { updateStudents: false })).status).toBe(409)
    expect((await call('POST', '/coach/plans/tpl_old_ppl/unpublish')).status).toBe(409)
    expect((await call('POST', '/coach/plans/tpl_old_ppl/versions/1/restore')).status).toBe(409)
  })

  it('excluir: recusado com alunos usando, permitido sem', async () => {
    expect((await call('DELETE', '/coach/plans/tpl_ppl')).status).toBe(409)
    expect((await call('DELETE', '/coach/plans/tpl_home')).status).toBe(204)
    expect(await summaryOf('tpl_home')).toBeUndefined()
    expect((await call('GET', '/coach/plans/tpl_home')).status).toBe(404)
  })

  it('nova ficha e duplicada nascem rascunho, sem versões', async () => {
    const created = (await call<PlanTemplateSummary>('POST', '/coach/plans')).data
    expect(created).toMatchObject({ status: 'draft', version: null, hasDraft: true })
    const t = await template(created.id)
    expect(t.published).toBeNull()
    expect(t.draft).not.toBeNull()

    const copy = (await call<PlanTemplateSummary>('POST', '/coach/plans/tpl_ppl/duplicate')).data
    expect(copy).toMatchObject({ status: 'draft', version: null, hasDraft: true, studentsUsing: 0 })
    expect((await call<PlanVersions>('GET', `/coach/plans/${copy.id}/versions`)).data).toEqual([])
  })
})

describe('API de fichas: cópias dos alunos', () => {
  const studentPlan = async (id: string) => (await call<{ plan: WorkoutPlan }>('GET', `/coach/students/${id}/workout-plan`)).data.plan
  const assignedOf = async (templateId: string) => (await list()).assigned.filter((a) => a.templateId === templateId)
  const json = { updateStudents: true }

  it('o aluno do fixture recebe a cópia do modelo dele', async () => {
    const [first] = (await assignedOf('tpl_ul')).filter((a) => a.studentId !== 'stu_renato')
    const plan = await studentPlan(first!.studentId)
    const ul = (await template('tpl_ul')).published!
    expect(plan.days.map((d) => d.name)).toEqual(ul.days.map((d) => d.name))
    expect(first).toMatchObject({ version: 1, customized: false })
  })

  it('o Renato começa ajustado, com a ficha dele', async () => {
    const renato = (await list()).assigned.find((a) => a.studentId === 'stu_renato')!
    expect(renato.customized).toBe(true)
    const own = await studentPlan('stu_renato')
    expect(own.days[0]!.exercises[0]!.id).not.toMatch(/^tpl_/)
  })

  it('mexer nas séries do aluno marca ajustada; ocultar um dia não', async () => {
    const [a, b] = (await assignedOf('tpl_ul')).filter((x) => x.studentId !== 'stu_renato')
    const planA = await studentPlan(a!.studentId)
    const day = planA.days[0]!
    expect((await call('PATCH', `/coach/students/${a!.studentId}/workout-plan/days/${day.id}/exercises/${day.exercises[0]!.id}`, { workingSets: 5 })).status).toBe(204)
    const planB = await studentPlan(b!.studentId)
    expect((await call('PUT', `/coach/students/${b!.studentId}/workout-plan/days/${planB.days[0]!.id}/visibility`, { visible: false })).status).toBe(204)
    const after = await assignedOf('tpl_ul')
    expect(after.find((x) => x.studentId === a!.studentId)!.customized).toBe(true)
    expect(after.find((x) => x.studentId === b!.studentId)!.customized).toBe(false)
  })

  it('publicar atualizando: troca as cópias sem ajuste e pula as ajustadas', async () => {
    const [custom, plain] = (await assignedOf('tpl_ul')).filter((x) => x.studentId !== 'stu_renato')
    const cp = await studentPlan(custom!.studentId)
    await call('PATCH', `/coach/students/${custom!.studentId}/workout-plan/days/${cp.days[0]!.id}/exercises/${cp.days[0]!.exercises[0]!.id}`, { workingSets: 6 })
    const total = (await assignedOf('tpl_ul')).length
    const customized = (await assignedOf('tpl_ul')).filter((x) => x.customized)

    const v1 = (await template('tpl_ul')).published!
    await call('PUT', '/coach/plans/tpl_ul', { plan: oneMoreSet(v1) })
    const pub = await call<PublishResult>('POST', '/coach/plans/tpl_ul/publish', json)
    expect(pub.data.updated).toBe(total - customized.length)
    expect(pub.data.skipped.map((s) => s.studentId)).toEqual(customized.map((c) => c.studentId))

    expect(firstSets(await studentPlan(plain!.studentId))).toBe(firstSets(v1)! + 1)
    expect(firstSets(await studentPlan(custom!.studentId))).toBe(6)
    const after = await assignedOf('tpl_ul')
    expect(after.find((x) => x.studentId === plain!.studentId)!.version).toBe(2)
    expect(after.find((x) => x.studentId === custom!.studentId)!.version).toBe(1)
  })

  it('publicar sem atualizar: ninguém muda', async () => {
    const [plain] = (await assignedOf('tpl_ul')).filter((x) => !x.customized)
    const v1 = (await template('tpl_ul')).published!
    await call('PUT', '/coach/plans/tpl_ul', { plan: oneMoreSet(v1) })
    const pub = await call<PublishResult>('POST', '/coach/plans/tpl_ul/publish', { updateStudents: false })
    expect(pub.data.updated).toBe(0)
    expect(firstSets(await studentPlan(plain!.studentId))).toBe(firstSets(v1))
    expect((await assignedOf('tpl_ul')).every((a) => a.version === 1)).toBe(true)
  })

  it('atribuir copia a publicada e limpa o ajuste', async () => {
    const ul = (await template('tpl_ul')).published!
    expect((await call('POST', '/coach/plans/tpl_ul/assign', { studentIds: ['stu_renato'], startsOn: '2026-10-26' })).status).toBe(204)
    const plan = await studentPlan('stu_renato')
    expect(plan.days.map((d) => d.name)).toEqual(ul.days.map((d) => d.name))
    expect(plan.startsOn).toBe('2026-10-26')
    expect((await list()).assigned.find((a) => a.studentId === 'stu_renato')).toMatchObject({ templateId: 'tpl_ul', version: 1, customized: false })
  })

  it('não atribui ficha em rascunho', async () => {
    const created = (await call<PlanTemplateSummary>('POST', '/coach/plans')).data
    expect((await call('POST', `/coach/plans/${created.id}/assign`, { studentIds: ['stu_renato'], startsOn: '2026-10-26' })).status).toBe(404)
  })

  it('aluno arquivado libera a exclusão do modelo', async () => {
    const [only] = await assignedOf('tpl_glute')
    expect((await call('DELETE', '/coach/plans/tpl_glute')).status).toBe(409)
    expect((await call('POST', '/coach/students/archive', { ids: [only!.studentId] })).status).toBe(204)
    expect((await call('DELETE', '/coach/plans/tpl_glute')).status).toBe(204)
  })

  it('excluir modelo de aluno arquivado: ao voltar, ele mantém a cópia (sem modelo)', async () => {
    const [only] = await assignedOf('tpl_glute')
    const glute = (await template('tpl_glute')).published!
    await call('POST', '/coach/students/archive', { ids: [only!.studentId] })
    expect((await call('DELETE', '/coach/plans/tpl_glute')).status).toBe(204)
    await call('POST', '/coach/students/unarchive', { ids: [only!.studentId] })
    expect((await studentPlan(only!.studentId)).days.map((d) => d.name)).toEqual(glute.days.map((d) => d.name))
    expect((await list()).assigned.find((a) => a.studentId === only!.studentId)).toMatchObject({ templateId: null, version: null })
  })

  it('exercício só no rascunho aparece em "Usado em" e não pode ser excluído', async () => {
    const plan = (await template('tpl_home')).published!
    const withEx = structuredClone(plan)
    withEx.days[0]!.exercises.push({ ...withEx.days[0]!.exercises[0]!, id: 'novo_1', exerciseId: 'ex_coach_plank_tap' })
    await call('PUT', '/coach/plans/tpl_home', { plan: withEx })
    const detail = (await call<{ usage: { items: { name: string; meta: string }[] } }>('GET', '/coach/library/exercises/ex_coach_plank_tap')).data
    expect(JSON.stringify(detail)).toContain('só no rascunho')
    expect((await call('DELETE', '/coach/library/exercises/ex_coach_plank_tap')).status).toBe(409)
  })
})
