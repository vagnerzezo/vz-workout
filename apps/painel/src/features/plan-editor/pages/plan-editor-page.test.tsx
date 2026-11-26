import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { namesPreview, type CoachPlans, type WorkoutPlan } from '@workspace/core'
import { renderApp } from '../../../test/render-app'

// Relógio fixo: quarta, 21/10/2026, 20h. O setup responde "não" ao matchMedia: abre a versão do celular.

const PPL = 'Hipertrofia — Push/Pull/Legs + Upper/Lower'

async function openEditor(path = '/fichas/tpl_ppl/editar') {
  const user = userEvent.setup()
  const utils = renderApp(path)
  await screen.findByRole('tablist', { name: 'Dia' }, { timeout: 3000 })
  return { user, ...utils }
}

const dayTab = (name: RegExp) => within(screen.getByRole('tablist', { name: 'Dia' })).getByRole('tab', { name })
const exercisesOf = (day: string) => within(screen.getByRole('region', { name: `Exercícios de ${day}` })).getAllByRole('article')
const fetchJson = async (url: string) => (await fetch(url)).json()

describe('Editor de ficha (celular)', () => {
  it('abre o modelo na fase atual, com o resumo do dia', async () => {
    await openEditor()
    expect(screen.getByRole('heading', { level: 1, name: PPL })).toBeInTheDocument()
    expect(screen.getByText('atualizada em 14/10')).toBeInTheDocument()
    const phases = screen.getByRole('radiogroup', { name: 'Fase' })
    expect(within(phases).getAllByRole('radio').map((r) => r.textContent)).toEqual(['AdaptaçãoSem. 1–2 · séries ×0,7 · RIR 3', 'AcumulaçãoSem. 3–6 · séries ×1 · RIR 2', 'IntensificaçãoSem. 7–9 · séries ×0,8 · RIR 1', 'DeloadSem. 10 · séries ×0,5 · RIR 4'])
    expect(within(phases).getByRole('radio', { name: /Acumulação/ })).toHaveAttribute('aria-checked', 'true')
    expect(dayTab(/A · Push/)).toHaveAttribute('aria-selected', 'true')
    expect(exercisesOf('Treino A — Push')).toHaveLength(6)
    expect(screen.getByText('Séries').nextSibling).toHaveTextContent('22')
    expect(screen.getByRole('button', { name: 'Salvo' })).toBeDisabled()
  })

  it('a fase muda as séries do dia e o volume', async () => {
    const { user } = await openEditor()
    await user.click(within(screen.getByRole('radiogroup', { name: 'Fase' })).getByRole('radio', { name: /Deload/ }))
    expect(screen.getByText('Séries').nextSibling).toHaveTextContent('16') // 6 aquec./prep. + 10 válidas (×0,5)
    expect(screen.getByText('Deload: volume reduzido de propósito')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Volume semanal por músculo/ }))
    expect(within(screen.getByRole('list', { name: 'Séries por músculo' })).getAllByRole('listitem')[0]).toHaveTextContent('Peito')
  })

  it('edita o dia (válidas, ordem, trocar, adicionar, remover) e salva', async () => {
    const { user } = await openEditor()
    const first = exercisesOf('Treino A — Push')[0]!
    expect(first).toHaveAccessibleName('Supino inclinado (máquina)')
    await user.click(within(first).getByRole('button', { name: 'Aumentar Séries válidas de Supino inclinado (máquina)' }))
    expect(within(first).getByRole('group', { name: 'Séries válidas de Supino inclinado (máquina)' })).toHaveTextContent('4')
    expect(screen.getByText('alterações não salvas')).toBeInTheDocument()

    // Descer o primeiro
    await user.click(within(first).getByRole('button', { name: 'Opções de Supino inclinado (máquina)' }))
    await user.click(within(first).getByRole('button', { name: 'Descer' }))
    expect(exercisesOf('Treino A — Push').map((a) => a.getAttribute('aria-label')).slice(0, 2)).toEqual(['Crucifixo', 'Supino inclinado (máquina)'])

    // Trocar o crucifixo pelo supino reto
    const fly = exercisesOf('Treino A — Push')[0]!
    await user.click(within(fly).getByRole('button', { name: 'Opções de Crucifixo' }))
    await user.click(within(fly).getByRole('button', { name: 'Trocar' }))
    const swap = await screen.findByRole('dialog', { name: 'Trocar Crucifixo' })
    await user.type(within(swap).getByRole('searchbox', { name: 'Buscar exercício' }), 'supino reto')
    await user.click(within(swap).getByRole('button', { name: 'Trocar por Supino reto (barra)' }))
    await waitFor(() => expect(exercisesOf('Treino A — Push')[0]).toHaveAccessibleName('Supino reto (barra)'))

    // Adicionar pela biblioteca (filtro por grupo)
    await user.click(screen.getByRole('button', { name: '+ Adicionar exercício' }))
    const add = await screen.findByRole('dialog', { name: 'Adicionar ao Treino A — Push' })
    await user.click(within(within(add).getByRole('group', { name: 'Grupo muscular' })).getByRole('button', { name: 'Costas' }))
    await user.click(within(add).getByRole('button', { name: 'Adicionar Face pull' }))
    await waitFor(() => expect(exercisesOf('Treino A — Push')).toHaveLength(7))
    expect(dayTab(/A · Push/)).toHaveTextContent('7')

    // Remover o último
    const last = exercisesOf('Treino A — Push')[6]!
    await user.click(within(last).getByRole('button', { name: 'Opções de Face pull' }))
    await user.click(within(last).getByRole('button', { name: 'Remover' }))
    expect(exercisesOf('Treino A — Push')).toHaveLength(6)

    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }))
    expect(await screen.findByText('Rascunho salvo')).toBeInTheDocument()
    expect(screen.getByText('salvo agora')).toBeInTheDocument()
    const saved = await fetchJson('/api/coach/plans/tpl_ppl')
    expect(saved.draft.days[0].exercises.map((e: { exerciseId: string }) => e.exerciseId).slice(0, 2)).toEqual(['ex_bench_press', 'ex_incline_press_machine'])
    expect(saved.draft.days[0].exercises[1].workingSets).toBe(4)
  })

  it('renomear vale na lista de fichas depois de publicar', async () => {
    const { user } = await openEditor()
    await user.click(screen.getByRole('button', { name: 'Mais opções da ficha' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Renomear' }))
    const input = await screen.findByRole('textbox', { name: 'Nome da ficha' })
    await user.clear(input)
    await user.type(input, 'PPL + UL — bloco 3{Enter}')
    expect(screen.getByRole('heading', { level: 1, name: 'PPL + UL — bloco 3' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }))
    await screen.findByText('Rascunho salvo')
    const card = async () => (await fetchJson('/api/coach/plans')).templates.find((t: { id: string }) => t.id === 'tpl_ppl')
    expect(await card()).toMatchObject({ name: 'Hipertrofia — Push/Pull/Legs + Upper/Lower', hasDraft: true }) // o card mostra a publicada
    await fetch('/api/coach/plans/tpl_ppl/publish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ updateStudents: false }) })
    expect(await card()).toMatchObject({ name: 'PPL + UL — bloco 3', split: 'ABCDE · Push, Pull, Legs, Upper, Lower', version: 2 })
  })

  it('sair com alterações pede confirmação', async () => {
    const { user, router } = await openEditor()
    await user.click(screen.getByRole('button', { name: 'Aumentar Séries válidas de Crucifixo' }))
    await user.click(screen.getByRole('link', { name: 'Voltar para fichas de treino' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Sair sem salvar?' })
    await user.click(within(dialog).getByRole('button', { name: 'Continuar editando' }))
    expect(router.state.location.pathname).toBe('/fichas/tpl_ppl/editar')

    await user.click(screen.getByRole('link', { name: 'Voltar para fichas de treino' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sair sem salvar' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/fichas'))
  })

  it('ficha do aluno: abre no dia do link e o app do aluno recebe ao salvar', async () => {
    const { user } = await openEditor('/fichas/plan_hipertrofia_b2/editar?aluno=stu_renato&treino=day_c')
    expect(dayTab(/C · Legs/)).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('link', { name: 'Voltar para o aluno' })).toHaveAttribute('href', '/alunos/stu_renato?aba=treino')
    await user.click(screen.getByRole('button', { name: 'Diminuir Séries válidas de Cadeira adutora' }))
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))
    expect(await screen.findByText('Ficha de Renato salva')).toBeInTheDocument()

    const app = await fetchJson('/api/me/workout-plan')
    const adductor = app.plan.days.find((d: { id: string }) => d.id === 'day_c').exercises.find((e: { exerciseId: string }) => e.exerciseId === 'ex_adductor')
    expect(adductor.workingSets).toBe(2)
  })

  it('nova ficha: cria um modelo vazio e abre o editor', async () => {
    const { router } = renderApp('/fichas/nova')
    expect(await screen.findByRole('heading', { level: 1, name: 'Nova ficha' }, { timeout: 3000 })).toBeInTheDocument()
    expect(router.state.location.pathname).toMatch(/^\/fichas\/tpl_\d+\/editar$/)
    expect(screen.getByText('Nenhum exercício neste dia.')).toBeInTheDocument()
  })
})

describe('Editor de ficha: publicar', () => {
  const plans = async () => (await fetchJson('/api/coach/plans')) as CoachPlans
  const pplUsers = async () => (await plans()).assigned.filter((a) => a.templateId === 'tpl_ppl')
  const studentPlan = async (id: string) => ((await fetchJson(`/api/coach/students/${id}/workout-plan`)) as { plan: WorkoutPlan }).plan
  const crucifixo = (p: WorkoutPlan) => p.days[0]!.exercises.find((e) => e.exerciseId === 'ex_fly')!.workingSets

  it('publicar com alunos: pergunta, lista quem tem ajuste e atualiza os demais', async () => {
    const users = await pplUsers()
    const customized = users.filter((u) => u.customized)
    const plain = users.find((u) => !u.customized)!
    const before = crucifixo(await studentPlan(plain.studentId))
    const { user } = await openEditor()
    await user.click(screen.getByRole('button', { name: 'Aumentar Séries válidas de Crucifixo' })) // sem salvar: Publicar salva antes
    await user.click(screen.getByRole('button', { name: 'Publicar' }))
    const dialog = await screen.findByRole('alertdialog', { name: `Publicar v2 de ${PPL}?` })
    const box = within(dialog).getByRole('checkbox', { name: `Atualizar também a ficha dos ${users.length - customized.length} alunos que usam` })
    expect(box).toBeChecked()
    if (customized.length > 0) expect(dialog).toHaveTextContent(`continua${customized.length === 1 ? '' : 'm'} como est${customized.length === 1 ? 'á' : 'ão'}: ${namesPreview(customized.map((c) => c.studentName))}`)
    await user.click(within(dialog).getByRole('button', { name: 'Publicar' }))
    expect((await screen.findAllByText(/^Ficha publicada \(v2\)/)).length).toBeGreaterThan(0)
    expect(crucifixo(await studentPlan(plain.studentId))).toBe(before + 1)
    const t = await fetchJson('/api/coach/plans/tpl_ppl')
    expect(t.summary).toMatchObject({ version: 2, hasDraft: false })
  })

  it('publicar sem marcar: a ficha dos alunos não muda', async () => {
    const plain = (await pplUsers()).find((u) => !u.customized)!
    const before = crucifixo(await studentPlan(plain.studentId))
    const { user } = await openEditor()
    await user.click(screen.getByRole('button', { name: 'Aumentar Séries válidas de Crucifixo' }))
    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }))
    await screen.findByRole('button', { name: 'Salvo' })
    await user.click(screen.getByRole('button', { name: 'Publicar' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('checkbox'))
    await user.click(within(dialog).getByRole('button', { name: 'Publicar' }))
    expect((await screen.findAllByText(/^Ficha publicada \(v2\)/)).length).toBeGreaterThan(0)
    expect(crucifixo(await studentPlan(plain.studentId))).toBe(before)
  })

  it('sem alunos usando: publica direto, sem perguntar', async () => {
    const { user } = await openEditor('/fichas/tpl_home/editar')
    const first = within(screen.getByRole('region', { name: /^Exercícios de / })).getAllByRole('article')[0]!
    await user.click(within(first).getByRole('button', { name: /^Aumentar Séries válidas/ }))
    await user.click(screen.getByRole('button', { name: 'Publicar' }))
    expect((await screen.findAllByText(/^Ficha publicada \(v2\)/)).length).toBeGreaterThan(0)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('desfazer a mudança e publicar: avisa que não há nada novo, sem erro', async () => {
    const { user } = await openEditor()
    await user.click(screen.getByRole('button', { name: 'Aumentar Séries válidas de Crucifixo' }))
    await user.click(screen.getByRole('button', { name: 'Diminuir Séries válidas de Crucifixo' }))
    await user.click(screen.getByRole('button', { name: 'Publicar' }))
    expect((await screen.findAllByText('Nada novo para publicar: a ficha está igual à v1')).length).toBeGreaterThan(0)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.queryByText(/Não foi possível publicar/)).not.toBeInTheDocument()
  })

  it('nada para publicar: botão desativado', async () => {
    await openEditor()
    expect(screen.getByRole('button', { name: 'Publicar' })).toBeDisabled()
  })

  it('ficha nova (rascunho): sem Atribuir; ficha do aluno: sem Publicar', async () => {
    const created = await (await fetch('/api/coach/plans', { method: 'POST' })).json()
    const { user } = await openEditor(`/fichas/${created.id}/editar`)
    expect(screen.getByRole('button', { name: 'Publicar' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Mais opções da ficha' }))
    expect(screen.queryByRole('menuitem', { name: 'Atribuir a alunos' })).not.toBeInTheDocument()
  })

  it('ficha do aluno não tem Publicar', async () => {
    await openEditor('/fichas/plan_hipertrofia_b2/editar?aluno=stu_renato')
    expect(screen.queryByRole('button', { name: 'Publicar' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Salvo' })).toBeInTheDocument()
  })
})

describe('Editor de ficha (desktop)', () => {
  const original = window.matchMedia
  afterEach(() => {
    window.matchMedia = original
  })
  const desktop = () => {
    window.matchMedia = (query: string) => ({ ...original(query), matches: query === '(min-width: 1024px)' })
  }

  it('biblioteca ao lado, tabela de séries, volume e alertas', async () => {
    desktop()
    const { user } = await openEditor()
    const library = screen.getByRole('region', { name: 'Biblioteca' })
    await user.type(within(library).getByRole('searchbox', { name: 'Buscar exercício' }), 'barra fixa')
    await user.click(within(library).getByRole('button', { name: 'Adicionar Barra fixa ao Treino A — Push' }))
    const added = screen.getByRole('article', { name: 'Barra fixa' })
    expect(within(added).getAllByRole('row').map((r) => r.textContent)).toEqual([
      'SÉRIEREPSCARGA / ESFORÇODESCANSO',
      'Preparatória6–8~75% da carga de trabalho1min 30s',
      'Válida 18–12RIR 2 · última até a falha técnica1min 30s',
      'Válida 28–12RIR 2 · última até a falha técnica1min 30s',
      'Válida 38–12RIR 2 · última até a falha técnica1min 30s',
    ])
    expect(screen.getByText(/Dia sugerido: Segunda · fase Acumulação: RIR 2 nas válidas/)).toBeInTheDocument()

    const alerts = screen.getByRole('region', { name: 'Alertas' })
    expect(within(alerts).getAllByRole('listitem').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Atribuir a alunos' })).toBeDisabled() // salve antes

    await user.click(screen.getByRole('button', { name: '+ Dia' }))
    expect(dayTab(/Treino F — Novo treino/)).toBeInTheDocument()
  })
})
