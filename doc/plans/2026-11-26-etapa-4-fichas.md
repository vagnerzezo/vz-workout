# Etapa 4 — Fichas: rascunho, publicação e versões — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Modelos de ficha com rascunho, publicação versionada, despublicar, histórico com restauração, exclusão protegida, tela Ver separada de Editar, e atribuição que copia de verdade o conteúdo para o aluno.

**Architecture:** Tipos novos no `@workspace/core`; estado e regras na API simulada (`packages/mocks`, MSW), que é a fonte da verdade; o painel (React + TanStack Query) só consome. A ficha do aluno vira cópia real da versão publicada, com origem em `db.coach.planAssignments`.

**Tech Stack:** TypeScript, zod 4, MSW, React 19, react-router, TanStack Query, Vitest + Testing Library, Playwright.

**Spec:** `doc/specs/2026-11-26-etapa-4-fichas-design.md` (ler junto; este plano não repete as regras de lá).

## Global Constraints

- Textos de interface em português, tom do projeto; selos exatos: **Rascunho**, **v{n} · Publicada**, "Há alterações não publicadas".
- Ações via `ResourceActionMenu`, confirmações via `ResourceConfirmDialog`, toasts via `runAction` (`apps/painel/src/shared/`).
- Só leitura em arquivada: salvar rascunho, publicar, despublicar e restaurar versão → **409**.
- Excluir modelo com `studentsUsing > 0` → **409**; atribuir não publicado ou arquivado → **404** (mesmo padrão atual).
- Ajustado (`customized`) só por edição de conteúdo da cópia do aluno; mostrar/ocultar dia não conta.
- O Renato começa `customized: true` com `renatoPlan`; o app do aluno não muda até o treinador atribuir outra ficha a ele.
- Relógio dos testes: 21/10/2026 20h (setup do painel). Contagens do canvas que devem continuar: 8 modelos, 52 atribuídas, 5 arquivadas, PPL com 18 alunos.
- Validação final: `pnpm exec tsc -b apps/painel apps/aluno --noEmit`, `(cd packages/mocks && pnpm exec tsc --noEmit -p .)`, `pnpm lint`, `pnpm test`, `pnpm e2e --project=painel --project=painel-desktop`.

## Review Focus

1. **Publicar com o editor sujo** — Publicar no editor com mudanças não salvas deve salvar o rascunho antes; nunca publicar a versão anterior em silêncio. (Teste na Task 6.)
2. **Salvar sem mudança real** (ou desfazer tudo até ficar igual à publicada) — não deve aparecer "alterações não publicadas" nem gerar versão idêntica. (Teste na Task 2.)
3. **Restaurar versão com exercício já excluído** — o rascunho restaurado não pode quebrar o editor; os itens somem e o toast avisa. (Teste na Task 2.)
4. **Aluno arquivado ou convite** — não entra nas contagens de atualizar/pulados nem impede excluir modelo (como hoje em `studentsUsing`). (Teste na Task 3.)
5. **Despublicar e voltar a publicar sem mudança** — mantém o mesmo número de versão, não cria v+1. (Teste na Task 2.)

---

### Task 1: Tipos e funções puras no core

**Files:**
- Modify: `packages/core/src/schemas/plan-templates.ts`
- Create: `packages/core/src/workout/plan-versions.ts` (+ exportar no índice do core, como os vizinhos)
- Test: `packages/core/src/workout/plan-versions.test.ts`

**Interfaces — Produces:**
- `PlanStatus = z.enum(['draft','published'])`
- `PlanTemplateSummary` + `status: PlanStatus`, `version: number | null` (int ≥ 1), `hasDraft: boolean`
- `AssignedPlan` + `version: number | null`, `customized: boolean`
- `PlanTemplate = z.object({ summary, published: WorkoutPlan.nullable(), draft: WorkoutPlan.nullable() })`
- `PlanVersion = z.object({ version: int ≥1, publishedAt: z.iso.datetime(), name: string, days: int ≥1 })`, `PlanVersions = z.array(PlanVersion)`
- `PublishPlan = z.object({ updateStudents: z.boolean() })`
- `PublishResult = z.object({ summary: PlanTemplateSummary, updated: int ≥0, skipped: z.array(z.object({ studentId, studentName })) })`
- `RestoreResult = z.object({ template: PlanTemplate, removedExercises: int ≥0 })`
- `sameWorkoutContent(a: WorkoutPlan, b: WorkoutPlan): boolean` — compara `name`, `days`, `phases`, `durationWeeks`, `currentPhaseId`; ignora `id`, `updatedAt`, `validUntil`.
- `dropMissingExercises(plan: WorkoutPlan, known: ReadonlySet<string>): { plan: WorkoutPlan; removed: number }`
- `namesPreview(names: string[], max = 3): string` — "A, B, C e mais 2" / "A e B" / "A".

- [ ] **Step 1: Testes que falham** em `plan-versions.test.ts`:
  - `sameWorkoutContent` → `true` para cópia com `id`/`updatedAt`/`validUntil` diferentes; `false` ao mudar `workingSets` de um item.
  - `dropMissingExercises` com 1 exercício fora de `known` → `removed === 1` e o item sumiu só daquele dia.
  - `namesPreview(['Renato Alves'])` → `'Renato Alves'`; 2 nomes → `'A e B'`; 5 nomes → `'A, B, C e mais 2'`.
  - `PlanTemplate.parse({ summary, published: null, draft: null })` não precisa falhar no schema (regra fica na API).
- [ ] **Step 2:** `cd packages/core && pnpm exec vitest run src/workout/plan-versions.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** Implementar schemas e as três funções.
- [ ] **Step 4:** Mesmo comando → PASS. `pnpm exec tsc -b apps/painel --noEmit` vai acusar os consumidores (`plan-editor-page.tsx` usa `template.data.plan`) — esperado; corrigidos nas Tasks 2 e 5.
- [ ] **Step 5:** Commit `feat(core): tipos de versão e publicação de fichas`.

### Task 2: API simulada — ciclo de vida do modelo

**Files:**
- Modify: `packages/mocks/src/db.ts` (estado), `packages/mocks/src/handlers/coach-plans.ts`, `packages/mocks/src/fixtures/plan-templates.ts`
- Test: `apps/painel/src/features/plans/api/plans-api.test.ts` (novo; usa `fetch('/api/...')` contra o MSW do `src/test/setup.ts`, que já reseta o db)

**Interfaces:**
- Consumes: Task 1.
- Produces (db): `db.coach.templateVersions: Record<string, { version: number; publishedAt: string; plan: WorkoutPlan }[]>`, `db.coach.templateDrafts: Record<string, WorkoutPlan>`, `db.coach.templateStatus: Record<string, PlanStatus>` (ou campo no summary — escolha do implementador; `resetDb` limpa).
- Produces (helpers exportados de `coach-plans.ts`): `publishedOf(id): WorkoutPlan | null`, `draftOf(id): WorkoutPlan | null`, `templateById(id)`.
- Endpoints conforme a tabela do spec: `GET/PUT /coach/plans/:id`, `POST .../publish|unpublish|duplicate`, `GET .../versions`, `POST .../versions/:n/restore` (resposta `RestoreResult`), `DELETE /coach/plans/:id`, `POST /coach/plans` (rascunho).

- [ ] **Step 1: Testes que falham** (`plans-api.test.ts`), um `it` cada:
  - fixture: `GET /api/coach/plans` → `tpl_ppl` com `status 'published'`, `version 1`, `hasDraft false`; os 5 arquivados também `version 1`.
  - `PUT` em `tpl_ppl` com uma série a mais → `GET` dá `published` inalterado, `draft` com a mudança, `hasDraft true`, `version 1`.
  - `PUT` com conteúdo igual à publicada → `draft null`, `hasDraft false` (Review Focus 2).
  - `publish {updateStudents:false}` após PUT → `version 2`, `draft null`; `GET versions` → `[v2, v1]`.
  - `publish` sem rascunho e publicado → 409.
  - `unpublish` → `status 'draft'`; `publish` em seguida (sem rascunho) → `status 'published'`, **`version` continua 1** (Review Focus 5).
  - `POST versions/1/restore` após v2 → `draft` = conteúdo da v1, `published` = v2.
  - restore de versão com exercício próprio que foi excluído (crie exercício na biblioteca via `POST /api/coach/library/exercises`, ponha no modelo, publique, remova do modelo, publique, exclua o exercício, restaure v anterior) → `removedExercises 1`, rascunho sem o item (Review Focus 3).
  - arquivado (`tpl_old_ppl`): `PUT`, `publish`, `unpublish`, `restore` → 409.
  - `DELETE tpl_ppl` → 409; `DELETE tpl_home` (0 alunos) → 204 e some do `GET /coach/plans`.
  - `POST /coach/plans` → `status 'draft'`, `version null`, `hasDraft true`; `duplicate tpl_ppl` → cópia `draft`, `version null`, sem versões.
- [ ] **Step 2:** `cd apps/painel && pnpm exec vitest run src/features/plans/api/plans-api.test.ts` → FAIL.
- [ ] **Step 3:** Implementar. `templatePlans` atual vira a v1 preguiçosa de cada modelo (`templatePlan(t)`); card (nome, divisão, dias, semanas, fases) vem da publicada, ou do rascunho se nunca publicada; `updatedAt` = última gravação. Restaurar usa `dropMissingExercises` com os ids de `libraryExercises()`.
- [ ] **Step 4:** Mesmo comando → PASS; `(cd packages/mocks && pnpm exec tsc --noEmit -p .)` limpo.
- [ ] **Step 5:** Commit `feat(mocks): rascunho, publicação e versões de fichas`.

### Task 3: API simulada — cópia real do aluno e "em uso"

**Files:**
- Modify: `packages/mocks/src/db.ts` (`PlanAssignment` + `version: number; customized: boolean`), `packages/mocks/src/live-plan.ts`, `packages/mocks/src/handlers/coach-plans.ts`, `packages/mocks/src/handlers/coach-student.ts:342-395`
- Test: `apps/painel/src/features/plans/api/plans-api.test.ts` (mesmo arquivo, `describe('cópias dos alunos')`)

**Interfaces:**
- Consumes: Task 2 (`publishedOf`, endpoints).
- Produces: `assignmentOf(studentId): PlanAssignment | null` (db ou fallback de `baseTemplates()` com `version 1`, `customized: studentId === renatoMe.id`); `coachPlan(studentId)` passa a resolver `db.coach.plans[id]` → cópia preguiçosa da versão de origem → `renatoPlan` só para o Renato; `AssignedPlan.version/customized` preenchidos; `publish {updateStudents:true}` devolve `updated`/`skipped`.

- [ ] **Step 1: Testes que falham:**
  - `GET /api/coach/students/<1º aluno ativo do PPL que não é o Renato>/workout-plan` → `plan.days.length === 5` e nomes de dia do PPL (não os do `renatoPlan`).
  - Renato: `GET .../stu_renato/workout-plan` igual a `renatoPlan`; em `/coach/plans` aparece com `customized true`.
  - `PATCH` de séries na cópia de um aluno → `customized true`; `PUT .../visibility` em outro → continua `false`.
  - `PUT` em `tpl_ppl` + `publish {updateStudents:true}` → `updated === 17` (18 − Renato, se o Renato estiver no PPL; caso contrário 18 menos os ajustados do teste) e `skipped` contém o aluno ajustado; a cópia de um não ajustado tem a série nova e `version 2`; a do ajustado não muda.
  - `publish {updateStudents:false}` → nenhuma cópia muda; `assigned` mostra `version 1`.
  - `assign tpl_ul` para o aluno ajustado → cópia = conteúdo da v1 do UL, `customized false`.
  - `assign` de modelo `draft` (`POST /coach/plans` novo) → 404.
  - arquivar um aluno do `tpl_glute` (1 aluno) → `DELETE tpl_glute` passa a 204 (Review Focus 4).
  - "Usado em": exercício só no rascunho de um modelo aparece em `exerciseUsage` com meta contendo "só no rascunho"; excluir esse exercício → 409.
- [ ] **Step 2:** Rodar o arquivo → FAIL nos novos.
- [ ] **Step 3:** Implementar. `exerciseInAnyPlan` = publicada atual + rascunho de cada modelo + `coachPlan` de cada aluno com atribuição; `exerciseUsage` conta alunos pelo conteúdo real das cópias.
- [ ] **Step 4:** Rodar o arquivo → PASS. Depois `cd apps/painel && pnpm exec vitest run` inteiro: ajustar asserções que dependiam de todo aluno ter o `renatoPlan` (anotar no commit quais).
- [ ] **Step 5:** Commit `feat(mocks): ficha do aluno como cópia real da versão publicada`.

### Task 4: Painel — queries e rotas

**Files:**
- Modify: `apps/painel/src/features/plans/api/queries.ts`, `apps/painel/src/features/plan-editor/api/queries.ts`, `apps/painel/src/app/router.tsx`, `apps/painel/src/features/plan-editor/pages/new-plan-page.tsx`, `apps/painel/src/features/student-profile/components/workout-tab.tsx:73,292,323`, `e2e/painel/routes.spec.ts`
- Test: `apps/painel/src/features/plan-editor/pages/plan-editor-page.test.tsx` (ajustar caminhos)

**Interfaces — Produces:**
- `usePublishPlan(id)` → `mutate(PublishPlan)` resolve `PublishResult`; invalida `planKeys.all` e `refreshPortfolio`.
- `useUnpublishPlan()`, `useDeletePlan()` (`(id) => …`, invalidam `planKeys.all`).
- `usePlanVersions(id, enabled)` → `PlanVersions`; `useRestoreVersion(id)` → `mutate(n)` resolve `RestoreResult`, faz `setQueryData(templateKey(id), r.template)`.
- `useSaveTemplate(id)` inalterado na assinatura (agora salva rascunho).
- Rotas: `fichas/:id` → `plan-view-page` (Task 5); `fichas/:id/editar` → `plan-editor-page`.

- [ ] **Step 1:** Nos testes do editor, trocar `renderApp('/fichas/tpl_ppl…')` por `/fichas/tpl_ppl/editar…` e `?aluno=` idem; adicionar `it('nova ficha abre em /fichas/:id/editar')` checando `router.state.location.pathname`.
- [ ] **Step 2:** `pnpm exec vitest run src/features/plan-editor` → FAIL (rota não existe).
- [ ] **Step 3:** Implementar hooks e rotas; atualizar links do `workout-tab` e o `new-plan-page`; adicionar `'/fichas/tpl_ppl/editar'` ao array de `routes.spec.ts`.
- [ ] **Step 4:** Mesmo comando → PASS.
- [ ] **Step 5:** Commit `feat(painel): rotas Ver e Editar de ficha e queries de publicação`.

### Task 5: Painel — tela Ver (só leitura) e histórico

**Files:**
- Modify: `apps/painel/src/features/plan-editor/pages/plan-editor-page.tsx` (prop `readOnly`; lê `draft ?? published` ou `published ?? draft`)
- Create: `apps/painel/src/features/plan-editor/pages/plan-view-page.tsx` (wrapper fino: `readOnly`), `apps/painel/src/features/plan-editor/components/plan-status-badge.tsx`, `apps/painel/src/features/plan-editor/components/versions-drawer.tsx`
- Test: `apps/painel/src/features/plan-editor/pages/plan-view-page.test.tsx`

**Interfaces:**
- Consumes: Task 4 hooks.
- Produces: `<PlanStatusBadge summary={PlanTemplateSummary} />` (usado também no card, Task 7); `<VersionsDrawer templateId open onOpenChange current={number|null} hasDraft />`.

- [ ] **Step 1: Testes que falham:**
  - `/fichas/tpl_ppl`: selo "v1 · Publicada"; link/botão "Editar" para `/fichas/tpl_ppl/editar`; **não** existem botões "Salvar rascunho", "+ Dia", nem "Remover" de exercício; abas de dia e fases funcionam.
  - após `PUT` (via fetch) em `tpl_ppl`: aviso "Há alterações não publicadas", e o Ver ainda mostra a série antiga.
  - menu ⋯ → "Histórico de versões" lista "v1"; após publicar v2 lista v2 (atual) e v1 com "Voltar para esta versão"; clicar com rascunho existente pede confirmação; confirmar navega para `/fichas/tpl_ppl/editar` com o conteúdo da v1.
  - restore com `removedExercises > 0` → toast contendo "saíram do rascunho".
  - "Excluir" desativado em `tpl_ppl` com explicação; em `tpl_home` exclui com confirmação e volta para `/fichas`.
- [ ] **Step 2:** `pnpm exec vitest run src/features/plan-editor/pages/plan-view-page.test.tsx` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** PASS, e `plan-editor-page.test.tsx` continua verde.
- [ ] **Step 5:** Commit `feat(painel): ficha em modo leitura e histórico de versões`.

### Task 6: Painel — editor com Salvar rascunho e Publicar

**Files:**
- Modify: `apps/painel/src/features/plan-editor/pages/plan-editor-page.tsx`
- Create: `apps/painel/src/features/plan-editor/components/publish-dialog.tsx`
- Test: `apps/painel/src/features/plan-editor/pages/plan-editor-page.test.tsx`

**Interfaces:**
- Consumes: `usePublishPlan`, `usePlans` (para `assigned` com `customized`), `namesPreview`.
- Produces: `<PublishDialog template={PlanTemplateSummary} assigned={AssignedPlan[]} open onOpenChange onPublished={(r: PublishResult) => void} />` (reusado na Task 7).

- [ ] **Step 1: Testes que falham:**
  - botão "Salvar" passa a se chamar "Salvar rascunho"; salvar → toast "Rascunho salvo"; a lista de fichas continua com `v1`.
  - "Publicar" em `tpl_ppl` abre diálogo "Publicar v2 de *Hipertrofia — Push/Pull/Legs + Upper/Lower*?", checkbox "Atualizar também a ficha dos N alunos que usam" marcado, e texto "… tem ajuste próprio e continua como está: Renato Alves" (se o Renato usa o PPL; senão, ajustar um aluno antes via PATCH).
  - publicar com checkbox desmarcado → toast "Ficha publicada (v2)"; cópia de um aluno não muda.
  - mudar séries **sem salvar** e clicar Publicar → após confirmar, `GET` mostra a mudança na v2 (Review Focus 1).
  - modelo sem alunos (`tpl_home`): Publicar não abre diálogo, publica direto.
  - editor da cópia do aluno (`?aluno=`) mantém "Salvar" e não mostra "Publicar".
  - "Atribuir" no editor some quando o modelo é rascunho.
- [ ] **Step 2:** Rodar o arquivo → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(painel): salvar rascunho e publicar ficha`.

### Task 7: Painel — card, lista, gaveta de atribuir e "Atribuídas"

**Files:**
- Modify: `apps/painel/src/features/plans/components/template-card.tsx`, `apps/painel/src/features/plans/pages/plans-page.tsx`, `apps/painel/src/features/plans/components/assign-plan-drawer.tsx`, `apps/painel/src/features/plans/components/assigned-list.tsx`
- Test: `apps/painel/src/features/plans/pages/plans-page.test.tsx`

**Interfaces — Consumes:** `PlanStatusBadge`, `PublishDialog`, `useUnpublishPlan`, `useDeletePlan`, `namesPreview`.

- [ ] **Step 1: Testes que falham:**
  - card do PPL tem "v1" e link do nome ainda `href="/fichas/tpl_ppl"` (Ver); menu tem Editar → `/fichas/tpl_ppl/editar`.
  - "Nova ficha" e duplicada mostram "Rascunho" e botão primário "Publicar" (não "Atribuir").
  - Despublicar no menu do PPL (confirmação) → card vira "Rascunho", botão "Publicar"; aba "Atribuídas" continua 52.
  - Excluir: no menu de `tpl_home` → confirmação `intent="delete"` → some da lista e contagem "Modelos" vira 7; no PPL o item está desativado.
  - Gaveta de atribuir com o Renato marcado → aviso "Renato Alves tem ajuste próprio; a ficha dele será substituída"; desmarcar some o aviso.
  - Card arquivado (`tpl_old_ppl`, aba Arquivadas): menu só com Duplicar, Restaurar e Excluir; sem Editar/Publicar/Despublicar.
  - Aba "Atribuídas": linha do Renato com selo "ajustada"; após publicar v2 sem atualizar, um aluno do PPL mostra "v1 (atual: v2)".
  - O teste existente "modelos com as contagens do canvas" continua verde (8 / 52 / 5 / 18).
- [ ] **Step 2:** `pnpm exec vitest run src/features/plans` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(painel): status, publicar, despublicar e excluir nos cards de ficha`.

### Task 8: e2e, validação e ponto de retomada

**Files:**
- Create: `e2e/painel/plans.spec.ts`
- Modify: `doc/ESTADO-ATUAL.md`

- [ ] **Step 1:** e2e: abrir `/fichas/tpl_ppl/editar`, mudar séries de um exercício, Publicar com "Atualizar também" marcado, abrir `/alunos/<aluno não ajustado do PPL>?aba=treino` e ver a série nova; abrir a do Renato e ver que não mudou.
- [ ] **Step 2:** `pnpm e2e --project=painel --project=painel-desktop` → todos passam (63 antigos + novos).
- [ ] **Step 3:** Rodar a validação completa (Global Constraints) → tudo verde. Registrar números de testes.
- [ ] **Step 4:** Atualizar `doc/ESTADO-ATUAL.md`: etapa 4 concluída, o que mudou, limitações, próxima etapa 5 (dietas).
- [ ] **Step 5:** Commit `test(e2e): publicar ficha atualiza alunos` e `docs: etapa 4 concluída`.
