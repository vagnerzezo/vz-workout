# Estado atual do projeto — ponto de retomada

**Atualizado em:** 26/11/2026
**Branch:** `feat/etapa-4-fichas` (a partir da `main`; ainda não mesclada nem enviada)
**Publicado em:** https://vzworkout.vercel.app (aluno na raiz, painel em `/admin`)

## ▶ Onde paramos (26/11/2026)

- **Etapa 4 (fichas) implementada** na branch `feat/etapa-4-fichas`. Falta: revisão final da branch, mesclar na `main` e enviar.
- Design: `doc/specs/2026-11-26-etapa-4-fichas-design.md` · Plano: `doc/plans/2026-11-26-etapa-4-fichas.md`.
- **Próximo passo: Etapa 5 — dietas** (mesmo padrão: exclusão protegida, rascunho/publicação/versões). Reaproveitar o que a etapa 4 criou (abaixo).

### Como validar (o mesmo usado nas etapas 1–3)

```bash
pnpm exec tsc -b apps/painel apps/aluno --noEmit   # typecheck de verdade (ver pendências)
(cd packages/mocks && pnpm exec tsc --noEmit -p .)
pnpm lint && pnpm test
pnpm e2e --project=painel --project=painel-desktop  # Chromium do Playwright já instalado
```

Última rodada (26/11): painel 154 testes, aluno 134, core 318; e2e do painel 66/66.

## Já feito

- Painel completo sobre a API simulada (MSW): alunos, fichas, dietas, check-ins, chat, notificações, financeiro, biblioteca, configurações/marca.
- Rodada de qualidade commitada (`13f724a`): e2e com Playwright, `pnpm dev`, `pnpm budget`, ajustes de a11y/performance.
- Deploy único na Vercel (`4c33a2a`).
- Etapas 1–3 do plano de gerenciamento: `7c12fea`, `d4be080`, `476756f`.

## Plano de gerenciamento (`doc/PLANO-ETAPA-1-GERENCIAMENTO-PAINEL.md`)

### Etapa 1 — padronização visual: concluída (19/11)

Componentes em `apps/painel/src/shared/`:
- `components/resource-actions.tsx`
  - `ResourceActionMenu`: menu ⋯ com ícone padrão por ação (`edit`, `duplicate`, `archive`, `restore`, `delete`…) e ações destrutivas separadas no fim.
  - `ActionIconButton`: botão só com ícone, com `aria-label` e tooltip.
- `components/resource-confirm-dialog.tsx` — `ResourceConfirmDialog` (`intent`: `archive` | `restore` | `delete`), com estado "…ando" e botões travados enquanto salva.
- `lib/run-action.ts` — `runAction`: toast de sucesso, ou de erro com "Tente de novo."

Aplicado em: cards de ficha e dieta, menu da linha de alunos, cabeçalho do perfil do aluno, `ArchiveDialog` de alunos.
Novo: arquivar ficha/dieta agora pede confirmação (antes arquivava direto).
Não foi criada nenhuma ação sem contrato de dados (ex.: excluir) — entra nas etapas seguintes.

Validação: `tsc -b`, lint, testes unitários e e2e do painel passando.

### Etapa 2 — alunos: concluída (19/11)

- **Editar dados** (`student-profile/components/edit-student-drawer.tsx`): nome, WhatsApp, e-mail, nascimento, altura, sexo e cidade.
  - Schema `StudentProfileEdit` no core reaproveita as regras do Novo aluno (nome e sobrenome, 11 dígitos, e-mail).
  - Avisa e bloqueia WhatsApp que já é de outro aluno (lookup + 409 da API).
  - Plano e cobrança ficam fora: mudam no Financeiro.
  - Entradas: botão "Editar" em Info › Dados pessoais, "Editar dados" no menu ⋯ do perfil e da lista (abre `/alunos/:id?aba=info&editar=1`).
- **Política de exclusão**: só **convite pendente** pode ser excluído de vez ("Excluir convite", com confirmação). Quem já tem cadastro/histórico só é arquivado (a API devolve 409).
- API simulada: `PATCH /api/coach/students/:id` e `DELETE /api/coach/students/:id`; edições e exclusões refletem na lista, perfil, contadores e dashboard.
- Peças de formulário (`field`, `Hint`, `Chips`…) movidas para `shared/components/form-parts.tsx`.
- Limitação: no celular a lista não tem menu ⋯ e o menu do perfil é só desktop; no celular edita-se pela aba Info, e excluir convite/arquivar pelo perfil não aparece (arquivar no celular já era assim).
- Tags: continua só adicionar (remover tag fica para depois).

### Etapa 3 — exercícios: concluída (19/11)

- **Editar exercício próprio** (o placeholder "chega em breve" saiu): nome, músculos, equipamento, nível, passo a passo, substituições (do mesmo músculo principal, até 5) e vídeo (manter, remover ou trocar por arquivo/link).
  - `new-exercise-form.tsx` virou `exercise-form.tsx` (criar e editar); o Novo exercício também ganhou nível e substituições.
  - Core: `NewExercise` com `level`/`alternatives` (com padrão) e `ExerciseEdit` (`keepVideo`).
- **Excluir exercício próprio** com confirmação. Bloqueado se alguma ficha usa — modelo ativo, **arquivado** (pode voltar) ou ficha de aluno; a tela desabilita o botão quando o "Usado em" > 0 e explica o 409 no caso da ficha arquivada.
- Exercícios da base: só "Duplicar e personalizar" (a API recusa editar/excluir com 403).
- API simulada: `PUT` e `DELETE /api/coach/library/exercises/:id`; excluído some também das substituições dos outros.
- Mídia continua simulada (só o nome do arquivo); upload real depende do backend.

### Etapa 4 — fichas: concluída (26/11)

- **Rascunho e publicação**: "Salvar rascunho" não muda nada para os alunos; "Publicar" cria v1, v2… Ao publicar com alunos usando, pergunta "Atualizar também a ficha dos N alunos que usam?"; quem tem **ajuste próprio** fica de fora, com aviso nominal.
- **Despublicar**: volta a rascunho e sai do Atribuir; quem já tem continua com a cópia. Republicar sem mudança mantém o número.
- **Histórico de versões** (todas guardadas): "Voltar para esta versão" cria rascunho; exercício já excluído da biblioteca sai do rascunho, com aviso.
- **Excluir** modelo só sem alunos (409 com vínculo). **Arquivada** é só leitura (Duplicar, Restaurar, Excluir).
- **Ver** (`/fichas/:id`, só leitura) separado de **Editar** (`/fichas/:id/editar`; cópia do aluno em `/fichas/:id/editar?aluno=`; link antigo com `?aluno=` redireciona).
- **Cópia real do aluno**: atribuir copia a versão publicada; editar séries/exercícios da ficha do aluno marca "ajustada" (ocultar dia não). A gaveta de atribuir avisa antes de substituir ficha ajustada. Alunos do fixture recebem a cópia do modelo deles (antes todos viam a ficha do Renato); o Renato segue com a dele, ajustada.
- "Usado em" (biblioteca) conta rascunhos e as fichas reais dos alunos; versões antigas não bloqueiam excluir exercício.
- Peças novas para reaproveitar na etapa 5: `PlanStatusBadge`, `PublishDialog`, `VersionsDrawer`, `PlanViewActions` (em `features/plan-editor/components/`), ações `history`/`publish`/`unpublish` no `ResourceActionMenu`, intent `unpublish` no `ResourceConfirmDialog`, `sameWorkoutContent`/`dropMissingExercises`/`namesPreview` no core.
- Testes da API simulada das fichas em `apps/painel/src/features/plans/api/plans-api.test.ts`; e2e em `e2e/painel/plans.spec.ts`.
- Observação: a suíte completa do painel às vezes estoura o tempo de 3–5 s num teste qualquer sob carga; rodando de novo passa.

### Próximas etapas
- Etapa 5 — dietas: excluir sem vínculos; rascunho/publicação/versões.
- Etapa 6 — notificações e financeiro.
- Etapa 7 — convite de equipe, logout, upload de logo.
- Etapa 8 — validação final.

## Pendências conhecidas
- `pnpm budget` falha: JS da primeira tela do app do aluno em 193 KB gzip (meta 170 KB). Já estava assim antes da etapa 1.
- O script `typecheck` dos apps (`tsc --noEmit`) não verifica nada, porque o `tsconfig.json` tem `files: []` e só referências. Use `tsc -b` (o `build` já usa).
- Projeto ainda sem backend, banco ou autorização server-side.
