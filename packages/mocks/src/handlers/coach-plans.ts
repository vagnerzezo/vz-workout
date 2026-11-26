import { http, HttpResponse } from 'msw'
import { addDays, addWeeks } from 'date-fns'
import type { AssignedPlan, CoachPlans, Exercise, PlanTemplate, PlanTemplateSummary, PlanVersions, PublishResult, RestoreResult } from '@workspace/core'
import { AssignPlan, dropMissingExercises, parseIsoDate, planSplit, PublishPlan, sameWorkoutContent, toIsoDate, WorkoutPlan } from '@workspace/core'
import { db, latency, newId, type PlanAssignment, type PlanVersionEntry } from '../db'
import { coachStudents } from '../fixtures/coach-students'
import { initialUsage, planTemplates } from '../fixtures/plan-templates'
import { renatoMe } from '../fixtures/renato'
import { templatePlan } from '../fixtures/template-plans'
import { coachPlan } from '../live-plan'
import { students } from './coach'
import { libraryExerciseIds, libraryExercises } from './coach-library'

const templates = () => (db.coach.templates ??= planTemplates(new Date()))

export const templateById = (id: string) => templates().find((t) => t.id === id)

/** Versões publicadas (a última vale). Os modelos do fixture nascem com a v1, montada na primeira leitura. */
function versionsOf(t: PlanTemplateSummary): PlanVersionEntry[] {
  return (db.coach.templateVersions[t.id] ??= [{ version: 1, publishedAt: `${t.updatedAt}T12:00:00.000Z`, plan: templatePlan(t) }])
}
const latestOf = (t: PlanTemplateSummary) => versionsOf(t).at(-1) ?? null

/** Conteúdo da última versão publicada (mesmo despublicada); null = nunca publicada. */
export const publishedOf = (id: string): WorkoutPlan | null => {
  const t = templateById(id)
  return t ? (latestOf(t)?.plan ?? null) : null
}
export const draftOf = (id: string): WorkoutPlan | null => db.coach.templateDrafts[id] ?? null

/** O que o card mostra: a publicada (o que os alunos recebem); só em rascunho, o rascunho. */
const cardPlan = (t: PlanTemplateSummary) => latestOf(t)?.plan ?? draftOf(t.id)!

/** Nome, divisão, semanas e fases acompanham a ficha do card; dias por semana só se mudou o número de dias (o 5x5 é AB alternado 3x). */
function syncCard(t: PlanTemplateSummary, before: WorkoutPlan) {
  const plan = cardPlan(t)
  Object.assign(t, { name: plan.name, split: planSplit(plan.days), durationWeeks: plan.durationWeeks, phaseCount: plan.phases.length, ...(plan.days.length !== before.days.length ? { daysPerWeek: plan.days.length } : {}) })
}

/** Rascunho guardado só se difere da publicada. */
function setDraft(t: PlanTemplateSummary, plan: WorkoutPlan) {
  const latest = latestOf(t)
  if (latest && sameWorkoutContent(latest.plan, plan)) delete db.coach.templateDrafts[t.id]
  else db.coach.templateDrafts[t.id] = plan
}

const contentOf = (t: PlanTemplateSummary): PlanTemplate => ({ summary: withUsage(t), published: latestOf(t)?.plan ?? null, draft: draftOf(t.id) })

/** Fichas que entram em "em uso": a publicada atual e o rascunho de cada modelo (versões antigas não contam). */
const livePlans = (t: PlanTemplateSummary) => [latestOf(t)?.plan, draftOf(t.id)].filter((p): p is WorkoutPlan => !!p)

/** Modelo de onde saiu a ficha de cada aluno ativo do fixture, na ordem da carteira (18 no PPL, 9 no Upper/Lower…). */
function baseTemplates(): Map<string, string> {
  const queue = initialUsage.flatMap(([id, n]) => Array<string>(n).fill(id))
  const active = coachStudents(new Date()).filter((s) => s.status === 'active')
  return new Map(active.flatMap((s, i) => (queue[i] ? [[s.id, queue[i]] as const] : [])))
}

/** De onde veio a ficha do aluno e se ela foi ajustada. */
export type PlanOrigin = { templateId: string | null; version: number | null; customized: boolean }

/** A atribuição gravada ou, no fixture, o modelo da carteira em v1 (o Renato já começa ajustado: tem a ficha dele). */
export function originOf(studentId: string, base = baseTemplates()): PlanOrigin | null {
  const a = db.coach.planAssignments[studentId]
  if (a) return { templateId: a.templateId, version: a.version, customized: a.customized }
  const templateId = base.get(studentId)
  return templateId ? { templateId, version: 1, customized: studentId === renatoMe.id } : null
}

/** A versão vira a ficha do aluno, com a vigência dele. */
const copyFor = (plan: WorkoutPlan, startsOn: string, validUntil: string): WorkoutPlan => ({ ...structuredClone(plan), startsOn, validUntil, updatedAt: toIsoDate(new Date()) })

/** Aluno do fixture ainda sem cópia gravada: copia a versão de origem (null para quem não tem origem ou já é ajustado). */
export function originPlan(studentId: string, endsOn?: string | null): WorkoutPlan | null {
  const o = originOf(studentId)
  const t = o?.templateId && !o.customized ? templateById(o.templateId) : undefined
  const v = t && (versionsOf(t).find((x) => x.version === o!.version) ?? latestOf(t))
  if (!v) return null
  const end = endsOn ?? students(new Date()).find((x) => x.id === studentId)?.planEndsOn ?? v.plan.validUntil
  const start = toIsoDate(addDays(addWeeks(parseIsoDate(end), -v.plan.durationWeeks), 1))
  return (db.coach.plans[studentId] = copyFor(v.plan, start, end))
}

/** Grava a origem do fixture como atribuição (mesma vigência), para poder mudar a versão ou o ajuste. */
function materialize(studentId: string): PlanAssignment | null {
  const existing = db.coach.planAssignments[studentId]
  if (existing) return existing
  const o = originOf(studentId)
  if (!o) return null
  const plan = coachPlan(studentId)
  return (db.coach.planAssignments[studentId] = { ...o, startsOn: plan.startsOn, endsOn: plan.validUntil })
}

/** O treinador mexeu no conteúdo da ficha do aluno: publicar não a atualiza mais. */
export function markCustomized(studentId: string) {
  const a = materialize(studentId)
  if (a) a.customized = true
}

/** Lista com as contagens de "alunos usando" calculadas da carteira atual (arquivar um aluno libera a vaga). */
function coachPlans(): CoachPlans {
  const base = baseTemplates()
  const list = students(new Date()).filter((s) => s.status !== 'archived')
  const assigned: AssignedPlan[] = list.flatMap((s) => {
    const o = originOf(s.id, base)
    if (!o || !s.planEndsOn) return []
    const plan = db.coach.plans[s.id] ?? originPlan(s.id, s.planEndsOn) ?? coachPlan(s.id)
    return [{ studentId: s.id, studentName: s.fullName, planName: plan.name, templateId: o.templateId, validUntil: s.planEndsOn, version: o.version, customized: o.customized }]
  })
  const using = (id: string) => assigned.filter((a) => a.templateId === id).length
  return { templates: templates().map((t) => ({ ...t, studentsUsing: using(t.id), version: latestOf(t)?.version ?? null, hasDraft: !!draftOf(t.id) })), assigned }
}

const notFound = () => HttpResponse.json({ message: 'Ficha não encontrada' }, { status: 404 })
const readOnly = () => HttpResponse.json({ message: 'Ficha arquivada: restaure para mexer' }, { status: 409 })

/** Algum modelo (inclusive arquivado, que pode voltar) ou ficha de aluno usa o exercício? Excluir quebraria a ficha. */
export function exerciseInAnyPlan(exerciseId: string): boolean {
  const plans = [...templates().flatMap(livePlans), ...coachPlans().assigned.map((a) => coachPlan(a.studentId)), ...Object.values(db.coach.plans)]
  return plans.some((p) => p.days.some((d) => d.exercises.some((e) => e.exerciseId === exerciseId)))
}

/** Fichas que usam o exercício: cada modelo e as cópias dos alunos que o usam (o "Usado em 18 fichas"). */
/** Fichas e cópias dos alunos, calculadas uma vez para várias contagens de "Usado em". */
export type UsageContext = CoachPlans
export const usageContext = (): UsageContext => coachPlans()

export function exerciseUsage(exerciseId: string, ctx: UsageContext = coachPlans()) {
  const { templates: list, assigned } = ctx
  const uses = (p: WorkoutPlan) => p.days.some((d) => d.exercises.some((e) => e.exerciseId === exerciseId))
  const items = list
    .filter((t) => !t.archived)
    .flatMap((t) => {
      const full = templateById(t.id)!
      const has = (p: WorkoutPlan | null | undefined) => p?.days.find((d) => d.exercises.some((e) => e.exerciseId === exerciseId))
      const published = has(latestOf(full)?.plan)
      const day = published ?? has(draftOf(t.id)) // um exercício só no rascunho também está em uso
      if (!day) return []
      const n = assigned.filter((a) => a.templateId === t.id && uses(coachPlan(a.studentId))).length // pela ficha real de cada aluno
      return [{ name: t.name, meta: `Modelo · Treino ${day.letter} — ${day.name} · ${n === 1 ? '1 aluno' : `${n} alunos`}${published ? '' : ' · só no rascunho'}`, link: `/fichas/${t.id}?treino=${day.id}`, students: n }]
    })
  const students = items.reduce((n, i) => n + i.students, 0)
  return { items: items.map(({ students: _s, ...rest }) => rest), templates: items.length, students, count: items.length + students }
}

const withUsage = (t: PlanTemplateSummary) => coachPlans().templates.find((x) => x.id === t.id) ?? t

export const coachPlanHandlers = [
  http.get('/api/coach/plans', async () => {
    await latency()
    return HttpResponse.json<CoachPlans>(coachPlans())
  }),

  // Biblioteca de exercícios (a do editor de ficha)
  http.get('/api/coach/exercises', async () => {
    await latency()
    return HttpResponse.json<Exercise[]>(libraryExercises())
  }),

  // "Nova ficha": um rascunho com o Treino A, que o editor abre em seguida (nunca publicada)
  http.post('/api/coach/plans', async () => {
    await latency()
    const today = toIsoDate(new Date())
    const t: PlanTemplateSummary = { id: newId('tpl'), name: 'Nova ficha', split: 'A · Novo treino', goal: 'hypertrophy', level: 'intermediate', atHome: false, daysPerWeek: 1, durationWeeks: 8, phaseCount: 3, studentsUsing: 0, updatedAt: today, archived: false, status: 'draft', version: null, hasDraft: true }
    const base = templatePlan(t)
    db.coach.templateVersions[t.id] = []
    db.coach.templateDrafts[t.id] = { ...base, days: [{ id: `${t.id}_a`, letter: 'A', name: 'Novo treino', weekday: 1, focus: [], exercises: [] }] }
    templates().unshift(t)
    return HttpResponse.json<PlanTemplateSummary>(withUsage(t), { status: 201 })
  }),

  http.get('/api/coach/plans/:id', async ({ params }) => {
    const t = templateById(params.id as string)
    if (!t) return notFound()
    await latency()
    return HttpResponse.json<PlanTemplate>(contentOf(t))
  }),

  // "Salvar rascunho": a publicada e os alunos não mudam até "Publicar"
  http.put('/api/coach/plans/:id', async ({ params, request }) => {
    const t = templateById(params.id as string)
    if (!t) return notFound()
    if (t.archived) return readOnly()
    const body = (await request.json().catch(() => null)) as { plan?: unknown } | null
    const parsed = WorkoutPlan.safeParse(body?.plan)
    if (!parsed.success) return HttpResponse.json({ message: 'Ficha inválida', issues: parsed.error.issues }, { status: 422 })
    await latency()
    const before = cardPlan(t)
    const today = toIsoDate(new Date())
    setDraft(t, { ...parsed.data, id: t.id, updatedAt: today })
    syncCard(t, before)
    t.updatedAt = today
    return HttpResponse.json<PlanTemplate>(contentOf(t))
  }),

  // Publicar: o rascunho vira a próxima versão; despublicada sem rascunho volta com a mesma versão
  http.post('/api/coach/plans/:id/publish', async ({ params, request }) => {
    const t = templateById(params.id as string)
    if (!t) return notFound()
    if (t.archived) return readOnly()
    const body = PublishPlan.safeParse(await request.json().catch(() => null))
    if (!body.success) return HttpResponse.json({ message: 'Informe updateStudents' }, { status: 422 })
    const draft = draftOf(t.id)
    if (!draft && t.status === 'published') return HttpResponse.json({ message: 'Nada novo para publicar' }, { status: 409 })
    await latency()
    const before = cardPlan(t)
    if (draft) {
      const versions = versionsOf(t)
      versions.push({ version: (versions.at(-1)?.version ?? 0) + 1, publishedAt: new Date().toISOString(), plan: draft })
      delete db.coach.templateDrafts[t.id]
    }
    t.status = 'published'
    syncCard(t, before)
    t.updatedAt = toIsoDate(new Date())
    const latest = latestOf(t)!
    const users = coachPlans().assigned.filter((a) => a.templateId === t.id)
    const skipped = users.filter((a) => a.customized).map((a) => ({ studentId: a.studentId, studentName: a.studentName }))
    let updated = 0
    if (body.data.updateStudents) {
      for (const a of users.filter((u) => !u.customized)) {
        const current = coachPlan(a.studentId)
        db.coach.plans[a.studentId] = copyFor(latest.plan, current.startsOn, current.validUntil)
        materialize(a.studentId)!.version = latest.version
        updated++
      }
    }
    return HttpResponse.json<PublishResult>({ summary: withUsage(t), updated, skipped: body.data.updateStudents ? skipped : [] })
  }),

  // Despublicar: sai do "Atribuir"; quem já tem continua com a cópia
  http.post('/api/coach/plans/:id/unpublish', async ({ params }) => {
    const t = templateById(params.id as string)
    if (!t) return notFound()
    if (t.archived) return readOnly()
    await latency()
    t.status = 'draft'
    return new HttpResponse(null, { status: 204 })
  }),

  http.get('/api/coach/plans/:id/versions', async ({ params }) => {
    const t = templateById(params.id as string)
    if (!t) return notFound()
    await latency()
    const list = [...versionsOf(t)].reverse().map((v) => ({ version: v.version, publishedAt: v.publishedAt, name: v.plan.name, days: v.plan.days.length }))
    return HttpResponse.json<PlanVersions>(list)
  }),

  // Voltar para uma versão: vira o rascunho (a publicada continua até publicar de novo)
  http.post('/api/coach/plans/:id/versions/:n/restore', async ({ params }) => {
    const t = templateById(params.id as string)
    if (!t) return notFound()
    if (t.archived) return readOnly()
    const v = versionsOf(t).find((x) => x.version === Number(params.n))
    if (!v) return HttpResponse.json({ message: 'Versão não encontrada' }, { status: 404 })
    await latency()
    const known = libraryExerciseIds()
    const { plan, removed } = dropMissingExercises(structuredClone(v.plan), known)
    const before = cardPlan(t)
    const today = toIsoDate(new Date())
    setDraft(t, { ...plan, id: t.id, updatedAt: today })
    syncCard(t, before)
    t.updatedAt = today
    return HttpResponse.json<RestoreResult>({ template: contentOf(t), removedExercises: removed })
  }),

  // Excluir de vez: só modelo que nenhum aluno usa (com vínculo, arquive)
  http.delete('/api/coach/plans/:id', async ({ params }) => {
    const t = templateById(params.id as string)
    if (!t) return notFound()
    if (withUsage(t).studentsUsing > 0) return HttpResponse.json({ message: 'Ficha em uso por alunos: arquive em vez de excluir' }, { status: 409 })
    await latency()
    // Alunos arquivados que usavam o modelo ficam com a cópia, sem vínculo (ao voltar, não perdem a ficha)
    const base = baseTemplates()
    for (const s of students(new Date())) {
      if (originOf(s.id, base)?.templateId !== t.id) continue
      db.coach.plans[s.id] = coachPlan(s.id)
      Object.assign(materialize(s.id)!, { templateId: null, version: null })
    }
    templates().splice(templates().indexOf(t), 1)
    delete db.coach.templateVersions[t.id]
    delete db.coach.templateDrafts[t.id]
    return new HttpResponse(null, { status: 204 })
  }),

  // Cópia do modelo para editar sem mexer no original: nasce rascunho, sem versões
  http.post('/api/coach/plans/:id/duplicate', async ({ params }) => {
    const source = templateById(params.id as string)
    if (!source) return notFound()
    await latency()
    const copy: PlanTemplateSummary = { ...source, id: newId('tpl'), name: `${source.name} (cópia)`, updatedAt: toIsoDate(new Date()), studentsUsing: 0, archived: false, status: 'draft', version: null, hasDraft: true }
    db.coach.templateVersions[copy.id] = []
    db.coach.templateDrafts[copy.id] = { ...structuredClone(draftOf(source.id) ?? cardPlan(source)), id: copy.id, name: copy.name, updatedAt: copy.updatedAt }
    templates().splice(templates().indexOf(source) + 1, 0, copy)
    return HttpResponse.json<PlanTemplateSummary>(withUsage(copy), { status: 201 })
  }),

  http.post('/api/coach/plans/:id/archive', async ({ params }) => {
    const t = templates().find((x) => x.id === params.id)
    if (!t) return notFound()
    await latency()
    t.archived = true // quem já usa continua com a cópia dele
    return new HttpResponse(null, { status: 204 })
  }),

  http.post('/api/coach/plans/:id/unarchive', async ({ params }) => {
    const t = templates().find((x) => x.id === params.id)
    if (!t) return notFound()
    await latency()
    t.archived = false
    return new HttpResponse(null, { status: 204 })
  }),

  // Cada aluno recebe uma cópia da versão publicada; a anterior deixa de valer
  http.post('/api/coach/plans/:id/assign', async ({ params, request }) => {
    const t = templates().find((x) => x.id === params.id && !x.archived && x.status === 'published')
    if (!t) return notFound()
    const body = AssignPlan.safeParse(await request.json().catch(() => null))
    if (!body.success) return HttpResponse.json({ message: 'Escolha os alunos e a data de início' }, { status: 422 })
    const known = new Set(students(new Date()).filter((s) => s.status !== 'archived').map((s) => s.id))
    if (!body.data.studentIds.every((id) => known.has(id))) return HttpResponse.json({ message: 'Aluno não encontrado' }, { status: 422 })
    await latency()
    const endsOn = toIsoDate(addDays(addWeeks(parseIsoDate(body.data.startsOn), t.durationWeeks), -1))
    const latest = latestOf(t)!
    for (const id of body.data.studentIds) {
      db.coach.plans[id] = copyFor(latest.plan, body.data.startsOn, endsOn) // substitui a anterior, inclusive ajustada
      db.coach.planAssignments[id] = { templateId: t.id, startsOn: body.data.startsOn, endsOn, version: latest.version, customized: false }
    }
    return new HttpResponse(null, { status: 204 })
  }),
]
