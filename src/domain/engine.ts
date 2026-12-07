import type { ActiveMatch, ArrivalRecord, Candidate, CompletedMatch, ComponentScore, Config, CourtId, Dataset, Generation, ObjectiveId, PlayerState, SessionState, SkippedPriorityPlayer, TeamMatch } from './types'
import { COURT_IDS, OBJECTIVES, RELAXATION_LAYER_COUNT } from './types'

export const clamp01 = (value: number) => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0))
export const round = (value: number, places = 3) => Number(value.toFixed(places))
export const allIds = (match: TeamMatch) => [...match.teamA, ...match.teamB]
export const effectiveGames = (player: PlayerState) => player.games + player.missedGames
export const averageWait = (player: PlayerState) =>
  player.completedWaits.length ? player.completedWaits.reduce((a, b) => a + b, 0) / player.completedWaits.length : 0
export const currentWait = (player: PlayerState, time: number) =>
  player.present && player.benchSince !== null ? Math.max(0, time - player.benchSince) : 0
export const waitingScore = (player: PlayerState, time: number, config: Config) =>
  config.waitCurrentWeight * currentWait(player, time) + (1 - config.waitCurrentWeight) * averageWait(player)
export const weightsTotal = (config: Config) => OBJECTIVES.reduce((total, id) => total + config.weights[id], 0)
export const configValid = (config: Config) => {
  if (Math.abs(weightsTotal(config) - 100) > 0.00001) return false
  if (!Object.values(config.weights).every(w => Number.isFinite(w) && w >= 0)) return false
  if (!Number.isFinite(config.waitCurrentWeight) || config.waitCurrentWeight < 0 || config.waitCurrentWeight > 1) return false
  if (config.layers.length !== RELAXATION_LAYER_COUNT || config.layers.some(l => !Number.isFinite(l.gameGap) || !Number.isFinite(l.skillGap) || l.gameGap < 0 || l.skillGap < 0)) return false
  if (!Number.isInteger(config.candidateLimit) || config.candidateLimit < 0) return false
  if (![config.gameSensitivity, config.gameScale, config.skillSensitivity, config.balanceSensitivity, config.diversityScale].every(v => Number.isFinite(v) && v > 0)) return false
  if (![config.teammateSensitivity, config.opponentSensitivity].every(v => Number.isFinite(v) && v >= 0)) return false
  return true
}

export const createSession = (dataset: Dataset): SessionState => ({
  datasetId: dataset.id,
  minute: 0,
  completedGames: 0,
  generationCount: 0,
  players: Object.fromEntries(dataset.players.map(p => [p.id, {
    ...p, present: p.afterGames === null && p.arrivalMinute <= 0,
    arrivedAt: p.afterGames === null && p.arrivalMinute <= 0 ? 0 : null,
    games: 0, missedGames: 0, isLatePriority: false,
    benchSince: p.afterGames === null && p.arrivalMinute <= 0 ? 0 : null,
    completedWaits: [],
  } satisfies PlayerState])),
  courts: {
    1: { durationIndex: 0, skippedPriorityPlayers: [], pending: null, active: null },
    2: { durationIndex: 0, skippedPriorityPlayers: [], pending: null, active: null },
  },
  history: [],
  arrivals: dataset.players
    .filter(player => player.afterGames === null && player.arrivalMinute <= 0)
    .map(player => arrivalRecord(player.id, 0, 0, 0, 0, 0)),
  message: 'Calibration session ready. Generate the first roster to begin.',
})
const selectedCandidate = (generation: Generation | null) =>
  generation?.candidates.find(candidate => candidate.id === generation.selectedId)

export const assignmentOf = (session: SessionState, id: string) => {
  for (const courtId of COURT_IDS) {
    const { active, pending } = session.courts[courtId]
    if (active?.selectedCandidate.players.includes(id)) return { courtId, status: 'Playing' } as const
    if (selectedCandidate(pending)?.players.includes(id)) return { courtId, status: 'Pending' } as const
  }
  return null
}

export const statusOf = (session: SessionState, id: string) => {
  if (!session.players[id]?.present) return 'Not arrived'
  return assignmentOf(session, id)?.status ?? 'Waiting'
}

const availableFor = (session: SessionState, player: PlayerState, courtId: CourtId) => {
  const assignment = assignmentOf(session, player.id)
  return player.present && (!assignment || (assignment.courtId === courtId && assignment.status === 'Pending'))
}

const compareRegularPriority = (a: PlayerState, b: PlayerState, session: SessionState, config: Config) =>
  effectiveGames(a) - effectiveGames(b) ||
  waitingScore(b, session.minute, config) - waitingScore(a, session.minute, config) ||
  (a.arrivedAt ?? Number.POSITIVE_INFINITY) - (b.arrivedAt ?? Number.POSITIVE_INFINITY) ||
  a.order - b.order || a.id.localeCompare(b.id)

const comparePlayers = (a: PlayerState, b: PlayerState, session: SessionState, config: Config) =>
  Number(b.isLatePriority) - Number(a.isLatePriority) || compareRegularPriority(a, b, session, config)

export const sortedQueue = (session: SessionState, config: Config) =>
  Object.values(session.players).filter(p => p.present && statusOf(session, p.id) !== 'Playing')
    .sort((a, b) => comparePlayers(a, b, session, config))

const pairKey = (a: string, b: string) => [a, b].sort().join('|')
const repetitions = (session: SessionState, a: string, b: string, kind: 'teammate' | 'opponent') => {
  const target = pairKey(a, b)
  return session.history.reduce((total, h) => {
    const [a1, a2] = h.match.teamA, [b1, b2] = h.match.teamB
    const pairs = kind === 'teammate'
      ? [pairKey(a1, a2), pairKey(b1, b2)]
      : [pairKey(a1, b1), pairKey(a1, b2), pairKey(a2, b1), pairKey(a2, b2)]
    return total + (pairs.includes(target) ? 1 : 0)
  }, 0)
}
export const getPairCount = repetitions

const component = (raw: number, normalized: number, weight: number, detail: string): ComponentScore => ({
  raw, normalized: clamp01(normalized), weight, points: (weight * clamp01(normalized)), detail,
})

export const scoreMatch = (match: TeamMatch, session: SessionState, config: Config, referenceWait: number): Candidate => {
  const playerIds = allIds(match)
  const players = playerIds.map(id => session.players[id])
  const games = players.map(effectiveGames)
  const gamePairwiseDetails: Candidate['gamePairwiseDetails'] = []
  const pairwiseDetails: Candidate['pairwiseDetails'] = []
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i].id
      const b = players[j].id
      gamePairwiseDetails.push({ a, b, difference: Math.abs(games[i] - games[j]) })
      pairwiseDetails.push({ a, b, difference: Math.abs(players[i].skill - players[j].skill) })
    }
  }
  const gamePairwiseSum = gamePairwiseDetails.reduce((sum, pair) => sum + pair.difference, 0)
  const averageGameDifference = gamePairwiseSum / 6
  const normalizedGame = config.gameFormula === 'inverse'
    ? 1 / (1 + config.gameSensitivity * averageGameDifference)
    : clamp01(1 - averageGameDifference / config.gameScale)
  const pairwiseSum = pairwiseDetails.reduce((a, p) => a + p.difference, 0)
  const avgPairwise = pairwiseSum / 6
  const teamSkillA = players[0].skill + players[1].skill
  const teamSkillB = players[2].skill + players[3].skill
  const teamDifference = Math.abs(teamSkillA - teamSkillB)
  const teammateDetails = [
    { a: match.teamA[0], b: match.teamA[1], count: repetitions(session, match.teamA[0], match.teamA[1], 'teammate') },
    { a: match.teamB[0], b: match.teamB[1], count: repetitions(session, match.teamB[0], match.teamB[1], 'teammate') },
  ]
  const opponentDetails = match.teamA.flatMap(a => match.teamB.map(b => ({ a, b, count: repetitions(session, a, b, 'opponent') })))
  const teamCount = teammateDetails.reduce((n, p) => n + p.count, 0)
  const opponentCount = opponentDetails.reduce((n, p) => n + p.count, 0)
  const avgTeammateRepetition = teamCount / 2
  const avgOpponentRepetition = opponentCount / 4
  const waitScores = players.map(p => waitingScore(p, session.minute, config))
  const aggregateWait = config.waitFormula === 'minimum' ? Math.min(...waitScores) : waitScores.reduce((a, b) => a + b, 0) / 4
  const normalizedWait = referenceWait > 0 ? clamp01(aggregateWait / referenceWait) : 0
  const diversity = (average: number, sensitivity: number) => config.diversityFormula === 'inverse'
    ? 1 / (1 + sensitivity * average)
    : clamp01(1 - sensitivity * average / config.diversityScale)
  const components: Record<ObjectiveId, ComponentScore> = {
    game: component(
      averageGameDifference,
      normalizedGame,
      config.weights.game,
      `Six effective-game differences total ${gamePairwiseSum} ÷ 6 = ${round(averageGameDifference, 3)}`,
    ),
    waiting: component(aggregateWait, normalizedWait, config.weights.waiting,
      `${config.waitFormula === 'mean' ? 'Mean' : 'Minimum'} roster WS ${round(aggregateWait, 2)} ÷ eligible max ${round(referenceWait, 2)}`),
    skill: component(avgPairwise, config.skillFormula === 'linear'
      ? 1 - pairwiseSum / 24
      : 1 / (1 + config.skillSensitivity * avgPairwise), config.weights.skill,
    `6 pairwise differences total ${pairwiseSum} / 6 = ${round(avgPairwise, 3)}; linear normalization 1 − ${pairwiseSum}/24`),
    balance: component(teamDifference, config.balanceFormula === 'linear'
      ? 1 - teamDifference / 12
      : 1 / (1 + config.balanceSensitivity * teamDifference), config.weights.balance,
    `|(${teamSkillA}) − (${teamSkillB})| = ${teamDifference}`),
    teammate: component(avgTeammateRepetition, diversity(avgTeammateRepetition, config.teammateSensitivity), config.weights.teammate,
    `(${teammateDetails.map(p => p.count).join(' + ')}) / 2 = ${round(avgTeammateRepetition, 3)} previous teammate pairings`),
    opponent: component(avgOpponentRepetition, diversity(avgOpponentRepetition, config.opponentSensitivity), config.weights.opponent,
    `(${opponentDetails.map(p => p.count).join(' + ')}) / 4 = ${round(avgOpponentRepetition, 3)} previous opponent pairings`),
  }
  const score = OBJECTIVES.reduce((total, key) => total + components[key].points, 0)
  const groupKey = playerIds.slice().sort().join('|')
  return {
    id: `${match.teamA.join('-')}__${match.teamB.join('-')}`, match, players: playerIds, groupKey,
    score, components, averageGameDifference, gamePairwiseDetails, pairwiseSum, avgPairwise, teamDifference,
    teamCount, opponentCount, pairwiseDetails, teammateDetails, opponentDetails,
  }
}

const threeCombinations = (ids: string[]) => {
  const sets: [string, string, string][] = []
  for (let a = 0; a < ids.length - 2; a++)
    for (let b = a + 1; b < ids.length - 1; b++)
      for (let c = b + 1; c < ids.length; c++) sets.push([ids[a], ids[b], ids[c]])
  return sets
}
const arrangements = (base: string, [a, b, c]: [string, string, string]): TeamMatch[] => [
  { teamA: [base, a], teamB: [b, c] },
  { teamA: [base, b], teamB: [a, c] },
  { teamA: [base, c], teamB: [a, b] },
]

const searchForBase = (base: PlayerState, queue: PlayerState[], config: Config) => {
  const baseEffectiveGames = effectiveGames(base)
  const partners = queue.filter(player => player.id !== base.id).map(player => ({
    id: player.id,
    gameDifference: Math.abs(effectiveGames(player) - baseEffectiveGames),
    skillDifference: Math.abs(player.skill - base.skill),
  }))
  const layerTraces: Generation['layerTraces'] = []
  const admitted = new Set<string>()
  for (const [index, layer] of config.layers.entries()) {
    const matches = partners.filter(partner =>
      partner.gameDifference <= layer.gameGap && partner.skillDifference <= layer.skillGap)
    const newlyAdmittedIds = matches.map(partner => partner.id).filter(id => !admitted.has(id))
    for (const id of newlyAdmittedIds) admitted.add(id)
    layerTraces.push({
      ...layer,
      index: index + 1,
      matchedCount: matches.length,
      newlyAdmittedIds,
      cumulativeCount: admitted.size,
      accepted: admitted.size >= 3,
    })
    if (admitted.size >= 3) break
  }
  return { baseEffectiveGames, partners, layerTraces, admitted }
}

const searchGeneration = (session: SessionState, config: Config, courtId: CourtId) => {
  // A re-evaluation can reuse its own reservation, while both active rosters and the other reservation stay excluded.
  const queue = Object.values(session.players).filter(player => availableFor(session, player, courtId))
    .sort((a, b) => comparePlayers(a, b, session, config))
  const skippedPriorityPlayers: SkippedPriorityPlayer[] = []
  for (const base of queue) {
    const search = searchForBase(base, queue, config)
    if (search.admitted.size >= 3) {
      return { generation: buildGeneration(base, search, queue, session, config, courtId, skippedPriorityPlayers), skippedPriorityPlayers }
    }
    if (base.isLatePriority) skippedPriorityPlayers.push({ id: base.id, eligibleCount: search.admitted.size })
    if (!skippedPriorityPlayers.length) break
  }
  return { generation: null, skippedPriorityPlayers }
}

const buildGeneration = (
  base: PlayerState,
  { baseEffectiveGames, partners, layerTraces, admitted }: ReturnType<typeof searchForBase>,
  queue: PlayerState[],
  session: SessionState,
  config: Config,
  courtId: CourtId,
  skippedPriorityPlayers: SkippedPriorityPlayer[],
): Generation => {
  const usedLayer = layerTraces.length
  // Keep queue priority when applying the existing optional search cap.
  const eligiblePartners = partners.filter(partner => admitted.has(partner.id))
    .sort((a, b) => compareRegularPriority(session.players[a.id], session.players[b.id], session, config))
  const candidatePool = config.candidateLimit > 0
    ? eligiblePartners.slice(0, Math.max(3, config.candidateLimit))
    : eligiblePartners
  const candidateIds = candidatePool.map(partner => partner.id)
  const refWait = Math.max(0, ...queue.map(p => waitingScore(p, session.minute, config)))
  const all = threeCombinations(candidateIds).flatMap(trio =>
    arrangements(base.id, trio).map(pairing => scoreMatch(pairing, session, config, refWait)))
  all.sort((a, b) => {
    const gameOrder = config.scoringMode === 'fairness-first'
      ? a.averageGameDifference - b.averageGameDifference
      : 0
    return gameOrder || b.score - a.score || a.id.localeCompare(b.id)
  })
  const eligibleIds = new Set(candidateIds)
  const excluded = Object.values(session.players).filter(p => p.id !== base.id && !eligibleIds.has(p.id)).map(p => {
    let reason = ''
    if (!p.present) reason = p.afterGames === null ? `Arrival at minute ${p.arrivalMinute}` : `Arrives after match ${p.afterGames}`
    else if (!availableFor(session, p, courtId)) {
      const assignment = assignmentOf(session, p.id)
      reason = `${assignment?.status} on Court ${assignment?.courtId}`
    }
    else if (admitted.has(p.id)) reason = 'Outside candidate search window'
    else if (layerTraces.every(layer => Math.abs(effectiveGames(p) - baseEffectiveGames) > layer.gameGap)) {
      reason = 'Outside game-gap threshold'
    }
    else reason = 'Did not meet both thresholds in any evaluated layer'
    return { id: p.id, reason }
  })
  return {
    courtId, number: session.generationCount + 1, atMinute: session.minute, baseId: base.id,
    baseGamesPlayed: base.games, baseMissedGames: base.missedGames, baseEffectiveGames,
    baseIsLatePriority: base.isLatePriority, skippedPriorityPlayers,
    baseWaitingScore: waitingScore(base, session.minute, config),
    sortedIds: queue.map(p => p.id), candidateIds, eligiblePartners, excluded,
    layerTraces, usedLayer, candidates: all, selectedId: all[0].id,
    config: structuredClone(config), referenceWait: refWait,
  }
}
export const evaluateGeneration = (session: SessionState, config: Config, courtId: CourtId = 1): Generation | null =>
  configValid(config) && !session.courts[courtId].active
    ? searchGeneration(session, config, courtId).generation
    : null

export const generate = (session: SessionState, config: Config, courtId: CourtId = 1): SessionState => {
  const court = session.courts[courtId]
  if (court.active) return session
  if (!configValid(config)) return { ...session, message: 'Weights must total 100%, and other formula parameters must be valid.' }
  const { generation: pending, skippedPriorityPlayers } = searchGeneration(session, config, courtId)
  if (!pending) return {
    ...session,
    courts: { ...session.courts, [courtId]: { ...court, skippedPriorityPlayers } },
    message: `Court ${courtId}: No eligible match found under the configured ${RELAXATION_LAYER_COUNT} layers.`,
  }
  return {
    ...session,
    courts: { ...session.courts, [courtId]: { ...court, pending, skippedPriorityPlayers: [] } },
    generationCount: pending.number,
    message: `Court ${courtId}: evaluated ${pending.candidates.length} doubles arrangements at layer ${pending.usedLayer} of ${RELAXATION_LAYER_COUNT}.`,
  }
}

export const cancelPending = (session: SessionState, courtId: CourtId): SessionState => {
  const court = session.courts[courtId]
  if (!court.pending) return session
  return {
    ...session,
    courts: { ...session.courts, [courtId]: { ...court, pending: null, skippedPriorityPlayers: [] } },
    message: `Court ${courtId}: Pending match canceled and players released.`,
  }
}

export const canChooseCandidate = (session: SessionState, courtId: CourtId, candidate: Candidate) =>
  candidate.players.every(id => availableFor(session, session.players[id], courtId))

export const chooseCandidate = (session: SessionState, candidateId: string, courtId: CourtId = 1): SessionState => {
  const court = session.courts[courtId]
  const pending = court.pending
  const candidate = pending?.candidates.find(item => item.id === candidateId)
  if (!pending || !candidate || !canChooseCandidate(session, courtId, candidate)) return session
  return {
    ...session,
    courts: { ...session.courts, [courtId]: { ...court, pending: { ...pending, selectedId: candidateId } } },
    message: `Alternative match selected for Court ${courtId}.`,
  }
}

export const nextDuration = (session: SessionState, dataset: Dataset, courtId: CourtId = 1) => {
  const sequence = dataset.durations[courtId]
  return sequence[session.courts[courtId].durationIndex % sequence.length]
}

export const sendToPlay = (session: SessionState, dataset: Dataset, courtId: CourtId = 1): SessionState => {
  const court = session.courts[courtId]
  const pending = court.pending
  const candidate = selectedCandidate(pending)
  if (court.active || !pending || !candidate || !canChooseCandidate(session, courtId, candidate)) return session
  const duration = nextDuration(session, dataset, courtId)
  const finishesAt = session.minute + duration
  if (!Number.isFinite(finishesAt) || finishesAt <= session.minute) {
    return { ...session, message: 'Match duration dataset requires positive minutes.' }
  }

  const players = { ...session.players }
  for (const id of candidate.players) {
    const p = players[id]
    players[id] = {
      ...p,
      completedWaits: [...p.completedWaits, currentWait(p, session.minute)],
      benchSince: null,
      isLatePriority: false,
    }
  }
  const cleared = candidate.players.filter(id => session.players[id].isLatePriority)
  const firstMatch = { courtId, generationNumber: pending.number, startedAt: session.minute }
  const arrivals = session.arrivals.map(record => {
    if (record.firstMatch || !candidate.players.includes(record.playerId) ||
      record.arrivedAt !== session.players[record.playerId].arrivedAt) return record
    return {
      ...record,
      firstMatch,
      priorityRemovedAt: session.players[record.playerId].isLatePriority ? session.minute : null,
    }
  })
  const active: ActiveMatch = {
    courtId,
    match: candidate.match,
    startedAt: session.minute,
    finishesAt,
    duration,
    selectedScore: candidate.score,
    config: pending.config,
    generation: pending,
    selectedCandidate: candidate,
  }
  return {
    ...session,
    players,
    courts: { ...session.courts, [courtId]: { ...court, pending: null, active } },
    arrivals,
    message: `Court ${courtId} started a ${duration}-minute match.` + cleared.map(id =>
      ` ${players[id].name}: Late Priority cleared. MissedGames remains ${players[id].missedGames}.`).join(''),
  }
}

export const nextFinish = (session: SessionState) =>
  Math.min(...COURT_IDS.map(id => session.courts[id].active?.finishesAt ?? Infinity))

function arrivalRecord(
  playerId: string,
  arrivedAt: number,
  minimumTotalGames: number,
  additionalMissedGames: number,
  missedGames: number,
  totalGames: number,
): ArrivalRecord {
  return {
    playerId, arrivedAt, minimumTotalGames, additionalMissedGames, missedGames, totalGames,
    priorityActivatedAt: additionalMissedGames > 0 ? arrivedAt : null,
    priorityRemovedAt: null,
    firstMatch: null,
  }
}

const admitArrivals = (players: SessionState['players'], joining: PlayerState[], minute: number) => {
  const existing = Object.values(players).filter(player => player.present)
  const minimum = existing.length ? Math.min(...existing.map(effectiveGames)) : 0
  return joining.map(player => {
    const additional = existing.length ? Math.max(0, minimum - effectiveGames(player)) : 0
    const updated = {
      ...player,
      present: true,
      arrivedAt: minute,
      benchSince: minute,
      missedGames: player.missedGames + additional,
      isLatePriority: additional > 0,
    }
    players[player.id] = updated
    return arrivalRecord(player.id, minute, minimum, additional, updated.missedGames, effectiveGames(updated))
  })
}

export const endGame = (session: SessionState): SessionState => {
  const minute = nextFinish(session)
  if (!Number.isFinite(minute)) return session

  const courts = { ...session.courts }
  const players = { ...session.players }
  const arrivals = [...session.arrivals]
  const scheduled = Object.values(players).filter(player =>
    !player.present && player.afterGames === null && player.arrivalMinute <= minute)
  // Minute-based arrivals before this finish see counts as of their own timestamp.
  const earlierMinutes = [...new Set(scheduled.map(player => player.arrivalMinute))]
    .filter(arrival => arrival < minute).sort((a, b) => a - b)
  for (const arrival of earlierMinutes) {
    arrivals.push(...admitArrivals(players, scheduled.filter(player => player.arrivalMinute === arrival), arrival))
  }

  const completed: CompletedMatch[] = []
  for (const courtId of COURT_IDS) {
    const court = courts[courtId]
    const active = court.active
    if (!active) continue
    // Account for floating-point rounding when editable decimal durations reach the same event time.
    const tolerance = Number.EPSILON * 4 * Math.max(minute, active.finishesAt)
    if (active.finishesAt - minute > tolerance) continue
    completed.push({ ...active, endedAt: minute, index: session.completedGames + completed.length + 1 })
    courts[courtId] = { ...court, durationIndex: court.durationIndex + 1, active: null }
    for (const id of active.selectedCandidate.players) {
      const player = players[id]
      players[id] = { ...player, games: player.games + 1, benchSince: minute }
    }
  }

  const completedGames = session.completedGames + completed.length
  const joiningNow = Object.values(players).filter(player => !player.present && (
    player.afterGames === null ? player.arrivalMinute <= minute : player.afterGames <= completedGames
  ))
  arrivals.push(...admitArrivals(players, joiningNow, minute))

  return {
    ...session,
    minute,
    completedGames,
    players,
    courts,
    history: [...session.history, ...completed],
    arrivals,
    message: `Match finishes at minute ${minute}: ${completed.map(match => `Court ${match.courtId}`).join(', ')}. Waiting scores and pairing history have updated.`,
  }
}

export const equityMetrics = (session: SessionState) => {
  const present = Object.values(session.players).filter(p => p.present)
  const games = present.map(p => p.games)
  const n = games.length
  const mean = n ? games.reduce((a, b) => a + b, 0) / n : 0
  const gini = n && mean ? games.reduce((sum, x) => sum + games.reduce((s, y) => s + Math.abs(x - y), 0), 0) / (2 * n * n * mean) : 0
  const waits = present.flatMap(p => p.completedWaits)
  const avgWait = waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : 0
  const maxWait = waits.length ? Math.max(...waits) : 0
  const varianceWait = waits.length ? waits.reduce((a, b) => a + (b - avgWait) ** 2, 0) / waits.length : 0
  const teamDiffs = session.history.map(m => {
    const [a, b, c, d] = allIds(m.match).map(id => session.players[id].skill)
    return Math.abs(a + b - c - d)
  })
  const avgTeamDiff = teamDiffs.length ? teamDiffs.reduce((a, b) => a + b, 0) / teamDiffs.length : 0
  const skillDispersion = session.history.map(h => {
    const ratings = allIds(h.match).map(id => session.players[id].skill)
    const avg = ratings.reduce((a,b) => a + b, 0) / 4
    return Math.sqrt(ratings.reduce((s,x) => s + (x-avg)**2,0) / 4)
  })
  const avgSkillDispersion = skillDispersion.length ? skillDispersion.reduce((a,b)=>a+b,0)/skillDispersion.length : 0
  const teammatePairs: Record<string,number> = {}, opponentPairs: Record<string,number> = {}
  for (const h of session.history) {
    const [[a,b],[c,d]] = [h.match.teamA, h.match.teamB]
    for (const key of [pairKey(a,b),pairKey(c,d)]) teammatePairs[key] = (teammatePairs[key] ?? 0)+1
    for (const key of [pairKey(a,c),pairKey(a,d),pairKey(b,c),pairKey(b,d)]) opponentPairs[key] = (opponentPairs[key] ?? 0)+1
  }
  const teammateRepeats = Object.values(teammatePairs).reduce((a,n)=>a+Math.max(0,n-1),0)
  const opponentRepeats = Object.values(opponentPairs).reduce((a,n)=>a+Math.max(0,n-1),0)
  return { gini, avgWait, maxWait, varianceWait, avgTeamDiff, avgSkillDispersion, teammateRepeats, opponentRepeats, actualGames: games.reduce((a, b) => a + b, 0) }
}
