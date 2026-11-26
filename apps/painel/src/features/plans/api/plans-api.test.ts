import { describe, expect, it } from 'vitest'
import type { CoachPlans, PlanTemplate, PlanTemplateSummary, PlanVersions, RestoreResult, WorkoutPlan } from '@workspace/core'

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
