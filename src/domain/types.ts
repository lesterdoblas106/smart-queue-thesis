export type ObjectiveId = 'game' | 'waiting' | 'skill' | 'balance' | 'teammate' | 'opponent'
export const OBJECTIVES: ObjectiveId[] = ['game', 'waiting', 'skill', 'balance', 'teammate', 'opponent']
export const OBJECTIVE_LABELS: Record<ObjectiveId, string> = {
  game: 'Game difference', waiting: 'Waiting priority', skill: 'Pairwise skill gap',
  balance: 'Team balance', teammate: 'Teammate diversity', opponent: 'Opponent diversity',
}

export interface PlayerSeed {
  id: string
  name: string
  skill: number
  order: number
  arrivalMinute: number
  afterGames: number | null
}
export const COURT_IDS = [1, 2] as const
export type CourtId = typeof COURT_IDS[number]

export interface Dataset {
  id: string
  name: string
  description: string
  players: PlayerSeed[]
  durations: Record<CourtId, number[]>
}
export interface PlayerState extends PlayerSeed {
  present: boolean
  arrivedAt: number | null
  games: number
  missedGames: number
  isLatePriority: boolean
  benchSince: number | null
  completedWaits: number[]
}
export interface TeamMatch { teamA: [string, string]; teamB: [string, string] }
export type ScoringMode = 'weighted' | 'fairness-first'
export const RELAXATION_LAYER_COUNT = 6
export interface Layer { gameGap: number; skillGap: number }
export interface Config {
  weights: Record<ObjectiveId, number>
  waitCurrentWeight: number
  layers: Layer[]
  candidateLimit: number
  scoringMode: ScoringMode
  gameFormula: 'inverse' | 'linear'
  gameSensitivity: number
  gameScale: number
  waitFormula: 'mean' | 'minimum'
  skillFormula: 'linear' | 'inverse'
  skillSensitivity: number
  balanceFormula: 'linear' | 'inverse'
  balanceSensitivity: number
  diversityFormula: 'inverse' | 'linear'
  teammateSensitivity: number
  opponentSensitivity: number
  diversityScale: number
}
export interface ComponentScore {
  raw: number
  normalized: number
  weight: number
  points: number
  detail: string
}
export interface Candidate {
  id: string
  match: TeamMatch
  players: string[]
  groupKey: string
  score: number
  components: Record<ObjectiveId, ComponentScore>
  averageGameDifference: number
  gamePairwiseDetails: { a: string; b: string; difference: number }[]
  pairwiseSum: number
  avgPairwise: number
  teamDifference: number
  teamCount: number
  opponentCount: number
  pairwiseDetails: { a: string; b: string; difference: number }[]
  teammateDetails: { a: string; b: string; count: number }[]
  opponentDetails: { a: string; b: string; count: number }[]
}
export interface CandidateEligibility {
  id: string
  gameDifference: number
  skillDifference: number
}
export interface LayerTrace extends Layer {
  index: number
  matchedCount: number
  newlyAdmittedIds: string[]
  cumulativeCount: number
  accepted: boolean
}
export interface SkippedPriorityPlayer {
  id: string
  eligibleCount: number
}

export interface Generation {
  courtId: CourtId
  number: number
  atMinute: number
  baseId: string
  baseGamesPlayed: number
  baseMissedGames: number
  baseEffectiveGames: number
  baseIsLatePriority: boolean
  skippedPriorityPlayers: SkippedPriorityPlayer[]
  baseWaitingScore: number
  sortedIds: string[]
  candidateIds: string[]
  eligiblePartners: CandidateEligibility[]
  excluded: { id: string; reason: string }[]
  layerTraces: LayerTrace[]
  usedLayer: number
  candidates: Candidate[]
  selectedId: string
  config: Config
  referenceWait: number
}
export interface ActiveMatch {
  courtId: CourtId
  match: TeamMatch
  startedAt: number
  finishesAt: number
  duration: number
  selectedScore: number
  config: Config
  generation: Generation
  selectedCandidate: Candidate
}
export interface CompletedMatch extends ActiveMatch { endedAt: number; index: number }
export interface CourtState {
  durationIndex: number
  skippedPriorityPlayers: SkippedPriorityPlayer[]
  pending: Generation | null
  active: ActiveMatch | null
}
export interface ArrivalRecord {
  playerId: string
  arrivedAt: number
  minimumTotalGames: number
  additionalMissedGames: number
  missedGames: number
  totalGames: number
  priorityActivatedAt: number | null
  priorityRemovedAt: number | null
  firstMatch: { courtId: CourtId; generationNumber: number; startedAt: number } | null
}

export interface SessionState {
  datasetId: string
  minute: number
  completedGames: number
  generationCount: number
  players: Record<string, PlayerState>
  courts: Record<CourtId, CourtState>
  history: CompletedMatch[]
  arrivals: ArrivalRecord[]
  message: string
}
