import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { WorkoutPlan } from '@workspace/core'
import { renderApp } from '../../../test/render-app'

// /fichas/:id — a ficha só para leitura (celular: o setup responde "não" ao matchMedia).

const PPL = 'Hipertrofia — Push/Pull/Legs + Upper/Lower'

async function openView(path = '/fichas/tpl_ppl') {
  const user = userEvent.setup()
  const utils = renderApp(path)
  await screen.findByRole('tablist', { name: 'Dia' }, { timeout: 3000 })
  return { user, ...utils }
}

const fetchJson = async (url: string) => (await fetch(url)).json()
const send = (method: string, url: string, body?: unknown) => fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })

/** Uma série a mais no primeiro exercício (Supino reto, 3 → 4 válidas). */
async function saveDraftWithOneMoreSet(id = 'tpl_ppl') {
  const { published } = (await fetchJson(`/api/coach/plans/${id}`)) as { published: WorkoutPlan }
  const plan = structuredClone(published)
  plan.days[0]!.exercises[0]!.workingSets += 1
  await send('PUT', `/api/coach/plans/${id}`, { plan })
  return plan
}

const openMenu = async (user: ReturnType<typeof userEvent.setup>, name = PPL) => user.click(screen.getByRole('button', { name: `Mais ações para ${name}` }))

describe('Ver ficha (só leitura)', () => {
  it('mostra a publicada sem controles de edição', async () => {
    await openView()
    expect(screen.getByRole('heading', { level: 1, name: PPL })).toBeInTheDocument()
    expect(screen.getByText('v1 · Publicada')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Editar' })).toHaveAttribute('href', '/fichas/tpl_ppl/editar')
    expect(screen.queryByRole('button', { name: /Salvar/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+ Adicionar exercício' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Aumentar Séries válidas/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Opções de / })).not.toBeInTheDocument()
    expect(screen.getAllByRole('article', { name: /./ }).length).toBeGreaterThan(0)
  })

  it('com rascunho: avisa e continua mostrando a publicada', async () => {
    const draft = await saveDraftWithOneMoreSet()
    await openView()
    expect(screen.getByText('Há alterações não publicadas')).toBeInTheDocument()
    const first = within(screen.getByRole('region', { name: 'Exercícios de Treino A — Push' })).getAllByRole('article')[0]!
    expect(first).toHaveTextContent(`${draft.days[0]!.exercises[0]!.workingSets - 1} válidas`)
  })

  it('histórico: lista as versões e volta para uma antiga como rascunho', async () => {
    const draft = await saveDraftWithOneMoreSet()
    await send('POST', '/api/coach/plans/tpl_ppl/publish', { updateStudents: false })
    await saveDraftWithOneMoreSet() // há rascunho: voltar pede confirmação
    const { user, router } = await openView()
    await openMenu(user)
    await user.click(await screen.findByRole('menuitem', { name: 'Histórico de versões' }))
    const list = await screen.findByRole('list', { name: 'Versões publicadas' })
    const items = within(list).getAllByRole('listitem')
    expect(items.map((i) => i.textContent)).toEqual([expect.stringMatching(/^v2.*atual/), expect.stringMatching(/^v1/)])
    await user.click(within(items[1]!).getByRole('button', { name: 'Voltar para esta versão' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Voltar para a v1?' })
    expect(dialog).toHaveTextContent('O rascunho atual será substituído')
    await user.click(within(dialog).getByRole('button', { name: 'Voltar para a v1' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/fichas/tpl_ppl/editar'))
    const t = await fetchJson('/api/coach/plans/tpl_ppl')
    expect(t.draft.days[0].exercises[0].workingSets).toBe(draft.days[0]!.exercises[0]!.workingSets - 1)
    expect(t.summary.version).toBe(2)
  })

  it('voltar para versão com exercício excluído avisa', async () => {
    const ex = await (await send('POST', '/api/coach/library/exercises', { name: 'Remada teste', primary: 'lats', secondary: [], equipment: 'Halter', steps: [], videoName: null, youtubeUrl: '' })).json()
    const { published } = (await fetchJson('/api/coach/plans/tpl_home')) as { published: WorkoutPlan }
    const withEx = structuredClone(published)
    withEx.days[0]!.exercises.push({ ...withEx.days[0]!.exercises[0]!, id: 'novo_1', exerciseId: ex.id })
    await send('PUT', '/api/coach/plans/tpl_home', { plan: withEx })
    await send('POST', '/api/coach/plans/tpl_home/publish', { updateStudents: false })
    await send('PUT', '/api/coach/plans/tpl_home', { plan: published })
    await send('POST', '/api/coach/plans/tpl_home/publish', { updateStudents: false })
    await send('DELETE', `/api/coach/library/exercises/${ex.id}`)

    const { user } = await openView('/fichas/tpl_home')
    await openMenu(user, 'Condicionamento em casa')
    await user.click(await screen.findByRole('menuitem', { name: 'Histórico de versões' }))
    const items = within(await screen.findByRole('list', { name: 'Versões publicadas' })).getAllByRole('listitem')
    await user.click(within(items[1]!).getByRole('button', { name: 'Voltar para esta versão' })) // v2, sem rascunho: sem confirmação
    expect(await screen.findByText(/1 exercício foi excluído da biblioteca e saiu do rascunho/)).toBeInTheDocument()
  })

  it('excluir: desativado com alunos usando; sem alunos, exclui e volta para a lista', async () => {
    const { user, router } = await openView()
    await openMenu(user)
    expect(await screen.findByRole('menuitem', { name: /Excluir/ })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('menuitem', { name: /Excluir/ })).toHaveTextContent('18 alunos usam')
    router.navigate('/fichas/tpl_home')
    await screen.findByRole('heading', { level: 1, name: 'Condicionamento em casa' })
    await openMenu(user, 'Condicionamento em casa')
    await user.click(await screen.findByRole('menuitem', { name: 'Excluir' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Excluir Condicionamento em casa?' })
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/fichas'))
    expect(await screen.findByText('Condicionamento em casa foi excluída')).toBeInTheDocument()
  })

  it('arquivada: sem Editar; menu com Duplicar, Restaurar e Excluir', async () => {
    const { user } = await openView('/fichas/tpl_old_ppl')
    expect(screen.queryByRole('link', { name: 'Editar' })).not.toBeInTheDocument()
    expect(screen.getByText('Arquivada')).toBeInTheDocument()
    await openMenu(user, 'Hipertrofia — PPL 2025')
    const items = (await screen.findAllByRole('menuitem')).map((i) => i.textContent)
    expect(items).toEqual(['Duplicar', 'Restaurar', 'Excluir'])
  })

  it('despublicada: o menu tem Publicar e publica de novo a v1', async () => {
    await send('POST', '/api/coach/plans/tpl_ppl/unpublish')
    const { user } = await openView()
    expect(screen.getByText('Rascunho')).toBeInTheDocument()
    await openMenu(user)
    await user.click(await screen.findByRole('menuitem', { name: 'Publicar' }))
    const dialog = await screen.findByRole('alertdialog', { name: `Publicar v1 de ${PPL}?` })
    await user.click(within(dialog).getByRole('button', { name: 'Publicar' }))
    expect((await screen.findAllByText(/^Ficha publicada \(v1\)/)).length).toBeGreaterThan(0)
    await waitFor(() => expect(screen.getByText('v1 · Publicada')).toBeInTheDocument())
  })

  it('link antigo com ?aluno= vai para o editor', async () => {
    const { router } = renderApp('/fichas/plan_hipertrofia_b2?aluno=stu_renato')
    await waitFor(() => expect(router.state.location.pathname).toBe('/fichas/plan_hipertrofia_b2/editar'))
    expect(router.state.location.search).toBe('?aluno=stu_renato')
  })
})
