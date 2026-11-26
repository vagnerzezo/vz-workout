import { delay } from 'msw'
import type { AppNotification, CoachSettings, BillingRules, CoachMessage, LibraryExercise, PixSettings, DietTemplate, SentNotification, NewStudent, PlanTemplateSummary, StudentProfileEdit, StudentAppSettings, StudentListItem, WorkoutPlan, Anamnesis, Charge, DietDay, LoggedSet, Message, NotificationSettings, ProgressPhoto, ShoppingListState, WaterLog, WeightEntry, WorkoutSession } from '@workspace/core'
import { toIsoDate } from '@workspace/core'
import { initialWater, mondayOf, type FinishedSession } from './fixtures/renato'
import { renatoLogin } from './fixtures/renato-auth'
import { renatoCharge } from './fixtures/renato-billing'
import { initialWeights, renatoPhotos } from './fixtures/renato-progress'

/** Estado em memória da API simulada. Volta ao início ao recarregar a página. */
type Db = {
  water: WaterLog
  weights: WeightEntry[]
  /** Séries enviadas durante o treino, por sessão e chave da série */
  liveSets: Record<string, Record<string, LoggedSet>>
  sessions: WorkoutSession[]
  /** Dias da dieta que o aluno já mexeu (ficha escolhida, refeições concluídas), por data */
  dietDays: Record<string, DietDay>
  /** Lista de compras: o que já foi comprado e os itens fora do plano */
  shopping: ShoppingListState
  /** Fotos de evolução (as dos check-ins enviados entram aqui) */
  photos: ProgressPhoto[]
  /** Check-ins já enviados, por id */
  sentCheckIns: string[]
  notifications: NotificationSettings
  /** Cobrança da renovação (null depois de paga) */
  charge: Charge | null
  /** Ids das notificações ainda não lidas */
  unreadNotifications: string[]
  /** Mensagens que o aluno mandou pelo app */
  sentMessages: Message[]
  /** O aluno já abriu a conversa (some a bolinha do chat na Home) */
  chatOpened: boolean
  /** Sessão do aluno (no app real é um cookie httpOnly) */
  loggedIn: boolean
  password: string
  loginAttempts: number
  recovery: { login: string; attempts: number; token: string | null } | null
  /** Quem aceitou o convite (primeiro acesso): a API passa a responder como aluna nova */
  newStudent: { fullName: string; anamnesis: Anamnesis | null } | null
  /** Painel do treinador: itens de atenção já resolvidos e aniversariantes já parabenizados */
  coach: { resolvedAttention: string[]; profileEdits: Record<string, StudentProfileEdit>; deleted: string[]; congratulated: string[]; archived: string[]; unarchived: string[]; resentInvites: string[]; addedTags: Record<string, string[]>; settings: Record<string, StudentAppSettings>; plans: Record<string, WorkoutPlan>; hiddenDays: Record<string, string[]>; created: CreatedStudent[]; templates: PlanTemplateSummary[] | null; templateVersions: Record<string, PlanVersionEntry[]>; templateDrafts: Record<string, WorkoutPlan>; planAssignments: Record<string, PlanAssignment>; dietTemplates: DietTemplate[] | null; dietAssignments: Record<string, DietAssignment>; studentDiets: Record<string, Record<string, DietTemplate>>; checkInReplies: Record<string, { text: string; at: string }>; checkInReminders: Record<string, string>; chat: CoachChatState; notif: { read: string[]; automations: Record<string, boolean>; prefs: Record<string, boolean>; history: SentNotification[] | null; toRenato: AppNotification[] }; finance: { decisions: Record<string, { status: 'paid' | 'rejected'; reason: string | null; at: string }>; reminded: Record<string, string>; pix: PixSettings | null; rules: BillingRules | null; plansActive: Record<string, boolean> }; library: { mine: LibraryExercise[]; shared: string[]; edited: Record<string, LibraryExercise>; deleted: string[] }; coachSettings: CoachSettings | null }
  nextId: number
}

/** Ficha atribuída pela lista de fichas: substitui a que o aluno tinha. */
/** Uma versão publicada de um modelo (a última é a que vale). */
export type PlanVersionEntry = { version: number; publishedAt: string; plan: WorkoutPlan }
/** templateId/version null: o modelo foi excluído e o aluno ficou com a cópia (sem vínculo). */
export type PlanAssignment = { templateId: string | null; startsOn: string; endsOn: string; version: number | null; customized: boolean }

/** Dieta atribuída pela lista de dietas: substitui as que o aluno tinha. */
export type DietAssignment = { templateIds: string[]; startsOn: string; endsOn: string; scaled: boolean }

/** Chat do painel: o que o treinador mandou (fora a conversa do Renato, que fica em `sentMessages`) e as marcações. */
export type CoachChatState = { sent: Record<string, CoachMessage[]>; read: Record<string, string>; notes: Record<string, string>; muted: Record<string, boolean>; onlyCoach: boolean; autoReply: boolean }

/** Aluno cadastrado pelo painel nesta sessão: fica pendente até usar o convite. */
export type CreatedStudent = { student: StudentListItem; form: NewStudent; planLabel: string; code: string }

const SESSION_KEY = 'mock-sessao'

function readSession(): boolean {
  try {
    return globalThis.localStorage?.getItem(SESSION_KEY) !== 'fora'
  } catch {
    return true
  }
}

function writeSession(on: boolean) {
  try {
    if (on) globalThis.localStorage?.removeItem(SESSION_KEY)
    else globalThis.localStorage?.setItem(SESSION_KEY, 'fora')
  } catch {
    // localStorage bloqueado: a sessão fica só na memória
  }
}

const initial = (): Db => ({
  water: initialWater(),
  weights: initialWeights(),
  liveSets: {},
  sessions: [],
  dietDays: {},
  shopping: { checkedIds: ['banana', 'ovos', 'arroz_branco'], extras: [] }, // como no canvas: 3 itens já comprados
  photos: renatoPhotos,
  sentCheckIns: [],
  notifications: { workout: true, meals: true, water: false, checkIn: true, chat: true, records: true, quietHours: true }, // como no canvas
  charge: renatoCharge(),
  unreadNotifications: ['n1', 'n2', 'n3'], // como no canvas: 3 não lidas
  sentMessages: [],
  chatOpened: false,
  loggedIn: readSession(),
  password: renatoLogin.password,
  loginAttempts: 0,
  recovery: null,
  newStudent: null,
  coach: { resolvedAttention: [], profileEdits: {}, deleted: [], congratulated: [], archived: [], unarchived: [], resentInvites: [], addedTags: {}, settings: {}, plans: {}, hiddenDays: {}, created: [], templates: null, templateVersions: {}, templateDrafts: {}, planAssignments: {}, dietTemplates: null, dietAssignments: {}, studentDiets: {}, checkInReplies: {}, checkInReminders: {}, chat: { sent: {}, read: {}, notes: {}, muted: {}, onlyCoach: false, autoReply: true }, notif: { read: [], automations: {}, prefs: {}, history: null, toRenato: [] }, finance: { decisions: {}, reminded: {}, pix: null, rules: null, plansActive: {} }, library: { mine: [], shared: [], edited: {}, deleted: [] }, coachSettings: null },
  nextId: 1,
})

export const db: Db = initial()

export function resetDb() {
  writeSession(true)
  Object.assign(db, initial())
}

/** Entrar/sair. Fica guardado no navegador para recarregar a página não deslogar. */
export function setLoggedIn(on: boolean) {
  db.loggedIn = on
  writeSession(on)
}

export const newId = (prefix: string) => `${prefix}_${db.nextId++}`

/**
 * Cenários para ver os estados que o design previu: abra o app com `?cenario=descanso`,
 * `?cenario=novo` (aluno recém-cadastrado), `?cenario=sem-ficha`, `?cenario=pausado` (cobrança vencida) ou `?cenario=erro`.
 */
export type Scenario = 'padrao' | 'descanso' | 'novo' | 'sem-ficha' | 'pausado' | 'erro'

let forced: Scenario | null = null

/** Para testes: força um cenário sem depender da URL. */
export function setScenario(s: Scenario | null) {
  forced = s
}

const known: Scenario[] = ['padrao', 'descanso', 'novo', 'sem-ficha', 'pausado', 'erro']

/**
 * O `?cenario=` da URL fica guardado na aba (sessionStorage): ao navegar pelo app o parâmetro some,
 * mas o cenário continua. `?cenario=padrao` volta ao normal.
 */
export function currentScenario(): Scenario {
  if (forced) return forced
  if (db.newStudent) return 'novo' // acabou de fazer o primeiro acesso
  const param = known.find((s) => s === new URLSearchParams(globalThis.location?.search ?? '').get('cenario'))
  try {
    if (param) globalThis.sessionStorage?.setItem('cenario', param)
    return param ?? known.find((s) => s === globalThis.sessionStorage?.getItem('cenario')) ?? 'padrao'
  } catch {
    return param ?? 'padrao' // sessionStorage bloqueado
  }
}

/** Latência realista: força a tela a desenhar o estado de carregamento. Nos testes, use 0. */
let latencyMs = 300

export function setLatency(ms: number) {
  latencyMs = ms
}

export const latency = () => delay(latencyMs)

/** Treinos concluídos no app nesta semana (além dos que o fixture já marca como feitos). */
export function finishedThisWeek(today: Date): FinishedSession[] {
  const monday = mondayOf(today).getTime()
  return db.sessions
    .filter((s) => new Date(s.finishedAt).getTime() >= monday)
    .map((s) => ({ dayId: s.dayId, date: toIsoDate(new Date(s.finishedAt)) }))
}
