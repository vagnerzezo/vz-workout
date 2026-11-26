# Etapa 4 — Fichas: rascunho, publicação e versões (design)

**Data:** 26/11/2026 · **Plano de origem:** `doc/PLANO-ETAPA-1-GERENCIAMENTO-PAINEL.md`, "Etapa 4"
**Escopo:** só fichas de treino (modelos) no painel e na API simulada. Dietas ficam para a etapa 5.

## Por quê

Hoje o modelo de ficha não tem ciclo de vida: "Salvar" grava direto, não há rascunho, não há histórico, e não dá para excluir. Além disso a ligação modelo → aluno é só de fachada: atribuir guarda `templateId` e datas, mas o conteúdo do modelo nunca chega ao aluno (todo aluno sem cópia própria vê a ficha fixa do Renato, `renatoPlan`). O treinador precisa poder mexer num modelo sem afetar ninguém até decidir publicar, e então escolher se os alunos que usam recebem a mudança.

## Objetivos

1. Estados: **rascunho** e **publicada**, com **arquivada** como marca à parte (como hoje).
2. "Salvar" guarda só o rascunho; **Publicar** cria uma versão numerada (v1, v2…).
3. Ao publicar com alunos usando, perguntar se atualiza as fichas deles; quem tem **ajuste próprio** fica de fora, com aviso nominal.
4. **Despublicar**: volta a rascunho, sai do "Atribuir"; quem já tem continua com a cópia.
5. **Histórico de versões** completo; "Voltar para a vN" cria um rascunho com aquele conteúdo (não apaga nada).
6. **Excluir** só modelo sem alunos usando; com vínculo, só arquivar (API devolve 409).
7. **Ver** (só leitura) separado de **Editar**.
8. Atribuir passa a copiar de verdade o conteúdo publicado para o aluno.
9. Testes de vínculos, publicação, versões e exclusão.

## Não objetivos

- Dietas (etapa 5), backend real, comparação visual entre versões, atribuir uma versão antiga específica, limite de versões guardadas.
- Mudar o app do aluno: o Renato continua com a ficha ajustada dele (`renatoPlan`) enquanto o treinador não atribuir outra a ele.

## Antiobjetivos (seria falha mesmo funcionando)

- Publicar sobrescrever silenciosamente a ficha ajustada de um aluno.
- Qualquer alteração chegar a aluno sem passar por "Publicar" + confirmação.
- Excluir um modelo que algum aluno usa.

## Abordagens consideradas

**Ligação modelo → aluno**
- **A — cópia real ao atribuir (escolhida).** O aluno recebe a cópia do conteúdo publicado, marcada com origem (modelo, versão, ajustada ou não). Atualizar = trocar o conteúdo das cópias não ajustadas. É o único jeito de o "atualizar alunos" ser verdadeiro.
- B — guardar só o número da versão. Descartada: o aluno mostraria "v3" com o treino de sempre.

**Tela "Ver"**
- **A — o mesmo editor em modo leitura (escolhida).** Uma tela só, a visualização bate sempre com o editor.
- B — página de resumo separada. Descartada: duas telas para manter sincronizadas.

## Decisões do treinador (registradas na conversa)

- Publicar com alunos usando: pergunta "Atualizar também os X alunos que usam?"; ajustados ficam de fora, com aviso de quem são.
- Guardar todas as versões; voltar a uma antiga cria rascunho e exige publicar de novo.
- Editar ficha publicada abre rascunho em cima; a publicada vale até nova publicação.
- Despublicar não mexe nas cópias dos alunos.
- Atribuir a aluno com ajuste próprio substitui a ficha dele, mas a gaveta avisa antes e permite desmarcar.

## Modelo de dados

### Core (`packages/core/src/schemas/plan-templates.ts`)

- `PlanStatus = z.enum(['draft', 'published'])`.
- `PlanTemplateSummary` ganha:
  - `status: PlanStatus`
  - `version: number | null` — número da versão publicada mais recente (`null` se nunca publicada).
  - `hasDraft: boolean` — existe rascunho **diferente** da publicada. *(Escolha minha:)* o PUT compara com a publicada e, se igual, descarta o rascunho; nunca publicada → `status: 'draft'`, `hasDraft: true`. Publicar exige `hasDraft` ou status `draft`, então não se cria versão idêntica.
  - `archived` continua como está (independe do status).
- `AssignedPlan` ganha `version: number | null` (versão que o aluno tem) e `customized: boolean` (ficha do aluno foi ajustada).
- `PlanTemplate` (GET `/coach/plans/:id`) passa a ser `{ summary, published: WorkoutPlan | null, draft: WorkoutPlan | null }` — pelo menos um não nulo. O editor abre `draft ?? published`; o "Ver" mostra `published ?? draft`.
- `PlanVersion = { version: number, publishedAt: iso datetime, name: string, days: number }` e `PlanVersions = PlanVersion[]` (mais recente primeiro).
- `PublishPlan` (corpo) = `{ updateStudents: boolean }`; `PublishResult` = `{ summary, updated: number, skipped: { studentId, studentName }[] }`.

### API simulada (`packages/mocks`)

Estado novo em `db.coach`:
- `templateVersions: Record<templateId, { version, publishedAt, plan }[]>`
- `templateDrafts: Record<templateId, WorkoutPlan>` — existe só quando há rascunho.
- A origem do aluno fica em `db.coach.planAssignments` (já guarda `templateId` e datas), que ganha `version` e `customized`. Não criar estrutura paralela: contagens, `assigned`, nomes pulados e o 409 de exclusão saem todos dela (com o fallback `baseTemplates()` do fixture). *(Escolha minha.)*

`db.coach.templatePlans` (atual) deixa de ser a fonte: a "publicada" é a última entrada de `templateVersions`. Remover ou converter — **escolha do construtor**.

**Exercício "em uso"** *(escolha minha)*: contam a **última versão publicada** de cada modelo, o **rascunho** de cada modelo e o **conteúdo real** de cada cópia de aluno. Versões antigas **não** bloqueiam excluir um exercício. "Voltar para a vN" que traga exercício já excluído: remove esses itens do rascunho restaurado e avisa ("2 exercícios foram excluídos da biblioteca e saíram do rascunho").

**"Usado em"** (`exerciseUsage`) *(escolha minha)*: lista modelos onde o exercício aparece na publicada ou no rascunho (meta indica "· só no rascunho" quando for o caso) e conta alunos pelo conteúdo real das cópias, não por `studentsUsing`. Assim todo 409 de exclusão de exercício tem explicação na tela.

Fixtures:
- Os 8 modelos ativos e os 5 arquivados começam **publicados em v1** (`publishedAt` = `updatedAt`), sem rascunho.
- Alunos ativos do fixture: origem = modelo de `baseTemplates()`, versão 1, `customized: false`. Conteúdo = cópia preguiçosa da v1 do modelo (criada na primeira leitura).
- Renato: origem do modelo dele com `customized: true`; conteúdo continua `renatoPlan`. App do aluno inalterado.
- `coachPlan(studentId)` (`live-plan.ts`) deixa de cair em `renatoPlan` para todo mundo: usa `db.coach.plans[id]` → cópia da versão de origem → `renatoPlan` só para o Renato. **Atenção:** a aba Treino de outros alunos vai mostrar a ficha do modelo deles; revisar testes/e2e que dependem do conteúdo antigo.
- Na cópia do aluno manter `id`, `validUntil` (= fim da atribuição / `planEndsOn`) e `currentPhaseId` coerentes; o resto vem da versão.

Endpoints (todos em `coach-plans.ts`):

| Método e caminho | O que faz |
|---|---|
| `GET /coach/plans` | Lista com `status`, `version`, `hasDraft`, e `assigned` com `version`/`customized`. |
| `POST /coach/plans` | Nova ficha: **rascunho**, `version: null`, só `draft`. |
| `GET /coach/plans/:id` | `{ summary, published, draft }`. |
| `PUT /coach/plans/:id` | Salva **rascunho** (`templateDrafts`). Não toca na publicada nem nos alunos. Resposta = `PlanTemplate`. |
| `POST /coach/plans/:id/publish` `{ updateStudents }` | Exige rascunho, ou status `draft` com versão existente (republicar sem mudança mantém o número). Com rascunho: cria `version + 1`, apaga o rascunho, `status: 'published'`. Se `updateStudents`, troca o conteúdo das cópias com `templateId` igual e `customized: false` e atualiza a versão delas. Arquivado → 409. Resposta = `PublishResult`. |
| `POST /coach/plans/:id/unpublish` | `status: 'draft'`; versões e cópias ficam. 204. Arquivado → 409. |
| `GET /coach/plans/:id/versions` | `PlanVersions`. |
| `POST /coach/plans/:id/versions/:n/restore` | `templateDrafts[id] = cópia da vN`; resposta `PlanTemplate`. |
| `DELETE /coach/plans/:id` | 409 se `studentsUsing > 0`; senão remove modelo, versões e rascunho. 204. |
| `POST /coach/plans/:id/duplicate` | Cópia nasce **rascunho**, sem versões, conteúdo = `draft ?? published`. |
| `POST /coach/plans/:id/assign` | 404 se arquivado **ou não publicado**. Copia a versão publicada para cada aluno, `planAssignments[id] = { templateId, startsOn, endsOn, version, customized: false }`. Substitui a cópia anterior, inclusive ajustada (vale também para o Renato: o app dele muda). |
| Edição da ficha do aluno (`PUT .../workout-plan`, `PATCH`/`DELETE` de exercício em `coach-student.ts`) | Marca `planAssignments[id].customized = true`. Mostrar/ocultar dia (`visibility`) **não** conta como ajuste. |

**Arquivada** *(escolha minha)*: só leitura. Salvar rascunho, publicar, despublicar e restaurar versão → 409; no painel, só Ver, Duplicar, Restaurar (desarquivar) e Excluir (sem alunos). O status é preservado: desarquivar uma publicada volta publicada e atribuível.

Card da lista: nome, divisão, dias, semanas e fases refletem a **publicada** (o que os alunos recebem); ficha só em rascunho reflete o rascunho. `updatedAt` = última gravação de qualquer um dos dois. *(Escolha minha — corrigir se preferir o rascunho no card.)*

`studentsUsing` segue contado pela carteira (`assigned`), não muda.

## Telas (`apps/painel`)

### Rotas (`app/router.tsx`)
- `/fichas/:id` → **Ver** (só leitura).
- `/fichas/:id/editar` → editor. O editor da cópia do aluno vai para `/fichas/:id/editar?aluno=…` (atualizar os links em `workout-tab.tsx:73,292,323`).
- "Nova ficha" (`new-plan-page.tsx`) navega para `/fichas/:id/editar`.
- `exerciseUsage` continua apontando para `/fichas/:id?treino=` (abre o Ver).
- Incluir `/fichas/tpl_ppl/editar` no `e2e/painel/routes.spec.ts`.

### Ver (`plan-editor-page.tsx` com `readOnly`)
- Mesmo layout do editor, sem "+ Dia", sem −/+, mover, trocar, remover, renomear, biblioteca e "Salvar". Abas de dia, fases e volume continuam.
- Mostra a publicada; se nunca publicada, o rascunho.
- Cabeçalho: selo **Rascunho** ou **v3 · Publicada**; se `hasDraft`, aviso "Há alterações não publicadas" com link para editar.
- Ações: **Editar** (primária); menu ⋯ com Histórico de versões, Publicar (se há rascunho ou está despublicada), Despublicar (se publicada), Duplicar, Arquivar/Restaurar, Excluir (desativado com explicação quando `studentsUsing > 0`, como na etapa 3).
- Ver na ficha do aluno (`?aluno=`) não existe: o perfil continua indo direto ao editor.

### Editor (`/fichas/:id/editar`)
- "Salvar" vira **Salvar rascunho**; ao lado, **Publicar**. Se houver mudanças não salvas, Publicar salva antes.
- Meta do cabeçalho inclui o status/versão.
- Editor da cópia do aluno (`?aluno=`) não muda de comportamento: salva direto na ficha dele (e marca ajustada).

### Confirmação de publicar
- Sem alunos usando: publica direto, toast "Ficha publicada (v4)".
- Com alunos: diálogo "Publicar v4 de *Push Pull Legs*?" com a opção marcada por padrão "Atualizar também a ficha dos 16 alunos que usam". Se houver ajustados: "2 alunos têm ajuste próprio e continuam como estão: Renato Alves, Júlia Costa" (até 3 nomes + "e mais N"). Botões: Publicar / Cancelar. Base: `ResourceConfirmDialog` (ou variação dele) e `runAction`.
- Os nomes/contagens vêm de `CoachPlans.assigned` (`templateId`, `customized`) — sem endpoint extra.

### Histórico de versões
- Drawer (celular) / painel lateral ou diálogo (desktop) — **escolha do construtor**, seguindo o padrão do projeto.
- Lista: "v3 · 12/11/2026 · 5 treinos", a atual marcada. Ação "Voltar para esta versão" nas antigas; se já houver rascunho, confirmar que ele será substituído. Depois, abre o editor.

### Card da lista (`template-card.tsx`) e página (`plans-page.tsx`)
- Selo: **Rascunho** / **v3**; ponto ou texto "alterações não publicadas" quando `hasDraft`.
- Link do nome → Ver. Menu: Editar, Duplicar, Publicar/Despublicar, Arquivar/Restaurar, Excluir (só sem alunos; confirmação `intent="delete"`).
- Botão primário: **Atribuir** se publicada; **Publicar** se rascunho; **Restaurar** se arquivada.
- **Gaveta de atribuir (decisão do treinador):** se algum aluno escolhido tem ficha ajustada, avisar antes de confirmar — "Renato Alves tem ajuste próprio; a ficha dele será substituída" (até 3 nomes + "e mais N"). O treinador confirma ou desmarca. Dado vem de `CoachPlans.assigned` (`customized`).
- Gaveta de atribuir só oferece fichas publicadas (o editor também tem "Atribuir" — ocultar quando rascunho).

### Aba "Atribuídas a alunos" (`assigned-list.tsx`)
- Mostrar a versão do aluno e o selo "ajustada" quando `customized`. Se a versão do aluno for menor que a publicada do modelo, "v2 (atual: v3)". *(Escolha minha: só informação, sem ação de atualizar individual — atribuir de novo resolve.)*

## Testes

- **Core:** schemas novos (`PlanTemplateSummary`, `AssignedPlan`, `PlanTemplate`, `PlanVersion`, `PublishPlan`).
- **Painel (Vitest + MSW, junto aos testes existentes de `plans-page` e `plan-editor-page`):**
  - salvar não cria versão nem muda aluno; publicar cria v+1;
  - publicar com `updateStudents` troca a cópia de não ajustados e preserva ajustados; sem a opção, ninguém muda;
  - diálogo lista ajustados;
  - despublicar tira do Atribuir e mantém cópias;
  - restaurar versão cria rascunho, não muda a publicada;
  - excluir: permitido sem alunos, desativado/409 com alunos; some da lista;
  - Ver não tem controles de edição; Editar sim;
  - editar ficha do aluno marca ajustada; ocultar dia não marca;
  - atribuir copia o conteúdo publicado; não atribui rascunho.
- **e2e do painel:** publicar com atualização e abrir a ficha de um aluno afetado; nova rota no `routes.spec.ts`.
- Validação final como nas etapas 1–3 (`tsc -b`, mocks `tsc`, lint, test, e2e).

## Fica a critério do construtor

- Ordem de implementação e divisão em commits.
- Converter ou remover `db.coach.templatePlans`.
- Formato do histórico no desktop.
- Textos finos dos toasts e selos, seguindo o tom atual.
- Se o modo leitura é um prop no mesmo componente ou um wrapper fino.

## Riscos

- Trocar o fallback de `coachPlan` muda o conteúdo da aba Treino de todos os alunos do fixture, exceto o Renato. Testes que contam exercícios/dias desses alunos podem quebrar.
- `exerciseUsage` ("Usado em") precisa olhar as versões publicadas e as cópias reais dos alunos; hoje soma `studentsUsing` do modelo.
