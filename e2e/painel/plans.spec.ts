import { expect, test, type Page } from '@playwright/test'
import { expectAccessible } from '../a11y'

// A API simulada roda no navegador: o estado vale até recarregar a página, então o fluxo inteiro navega pelo app.

type Assigned = { studentId: string; studentName: string; templateId: string; customized: boolean }
type Plan = { days: { name: string; exercises: { exerciseId: string; workingSets: number }[] }[] }

const api = <T,>(page: Page, path: string) => page.evaluate(async (p) => (await fetch(p)).json(), path) as Promise<T>
const flySets = (p: Plan) => p.days[0]!.exercises.find((e) => e.exerciseId === 'ex_fly')!.workingSets

test('publicar a ficha com "Atualizar também" muda a ficha de quem não tem ajuste', async ({ page }) => {
  await page.goto('/fichas/tpl_ppl')
  await expect(page.getByText('v1 · Publicada')).toBeVisible()
  await expectAccessible(page, 'ver ficha')

  const { assigned } = await api<{ assigned: Assigned[] }>(page, '/api/coach/plans')
  const users = assigned.filter((a) => a.templateId === 'tpl_ppl')
  const plain = users.find((a) => !a.customized)!
  const custom = users.find((a) => a.customized)
  const before = flySets((await api<{ plan: Plan }>(page, `/api/coach/students/${plain.studentId}/workout-plan`)).plan)
  const customBefore = custom && flySets((await api<{ plan: Plan }>(page, `/api/coach/students/${custom.studentId}/workout-plan`)).plan)

  await page.getByRole('link', { name: 'Editar' }).click()
  await page.getByRole('button', { name: 'Aumentar Séries válidas de Crucifixo' }).click()
  await page.getByRole('button', { name: 'Publicar' }).click()
  const dialog = page.getByRole('alertdialog', { name: /^Publicar v2 de / })
  await expect(dialog.getByRole('checkbox')).toBeChecked()
  await expectAccessible(page, 'publicar ficha')
  await dialog.getByRole('button', { name: 'Publicar' }).click()
  await expect(page.getByText(/^Ficha publicada \(v2\)/)).toBeVisible()

  const after = (await api<{ plan: Plan }>(page, `/api/coach/students/${plain.studentId}/workout-plan`)).plan
  expect(flySets(after)).toBe(before + 1)
  if (custom) expect(flySets((await api<{ plan: Plan }>(page, `/api/coach/students/${custom.studentId}/workout-plan`)).plan)).toBe(customBefore)

  // A ficha nova aparece no perfil do aluno (navegando pelo app, sem recarregar)
  await page.getByRole('link', { name: 'Voltar para fichas de treino' }).click()
  await page.getByRole('tab', { name: /^Atribuídas/ }).click()
  await page.getByRole('searchbox', { name: 'Buscar aluno ou ficha' }).fill(plain.studentName)
  await page.getByRole('list', { name: 'Fichas dos alunos' }).getByRole('link').first().click()
  await expect(page.getByRole('heading', { level: 1, name: plain.studentName })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Séries válidas de Crucifixo' }).first()).toContainText(String(before + 1))
})
