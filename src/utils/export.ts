import { effectiveGames } from '../domain/engine'
import type { Config, Dataset, Generation, SessionState } from '../domain/types'
import { OBJECTIVES } from '../domain/types'

const csvCell = (value: unknown) => {
  const text = String(value ?? '')
  const safe = /^[=+@\-\t\r]/.test(text) && Number.isNaN(Number(text)) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}
export const csv = (rows: unknown[][]) => rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
export const saveFile = (filename: string, content: string, mime = 'text/csv;charset=utf-8') => {
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
export const exportCandidates = (generation: Generation) => {
  const headers = ['Generation', 'Court', 'Minute', 'Rank', 'Selected', 'Team A', 'Team B', 'Base', 'Layer', 'Final Score', 'Mean Pairwise Game Difference', 'Pairwise Skill Sum', 'Team Difference',
    ...OBJECTIVES.flatMap(objective => [`${objective} raw`, `${objective} normalized`, `${objective} weight %`, `${objective} points`])]
  const rows = generation.candidates.map((candidate, idx) => [
    generation.number, generation.courtId, generation.atMinute, idx + 1, candidate.id === generation.selectedId,
    candidate.match.teamA.join(' + '), candidate.match.teamB.join(' + '), generation.baseId,
    generation.usedLayer, candidate.score.toFixed(5), candidate.averageGameDifference, candidate.pairwiseSum, candidate.teamDifference,
    ...OBJECTIVES.flatMap(o => [candidate.components[o].raw.toFixed(5), candidate.components[o].normalized.toFixed(5), candidate.components[o].weight, candidate.components[o].points.toFixed(5)]),
  ])
  saveFile(`smart-queue-court-${generation.courtId}-generation-${generation.number}.csv`, csv([headers, ...rows]))
}
export const exportTrace = (session: SessionState, config: Config, dataset: Dataset) => {
  saveFile('smart-queue-session-trace.json', JSON.stringify({ exportedAt: new Date().toISOString(),
    simulationMinute: session.minute, totalGames: session.completedGames, currentConfig: config,
    dataset, playerStats: Object.values(session.players).map(player => ({ ...player, totalGames: effectiveGames(player) })),
    history: session.history, arrivals: session.arrivals,
    courts: session.courts }, null, 2), 'application/json')
}
export const exportHistoryCSV = (session: SessionState) => {
  const rows = session.history.map(h => [h.index, h.courtId, h.startedAt, h.endedAt, h.duration,
    h.match.teamA.join(' + '), h.match.teamB.join(' + '), h.selectedScore,
    h.selectedCandidate.averageGameDifference, h.selectedCandidate.avgPairwise, h.selectedCandidate.teamDifference,
    ...OBJECTIVES.map(o => h.selectedCandidate.components[o].points), JSON.stringify(h.config)])
  saveFile('smart-queue-completed-matches.csv', csv([['Game #', 'Court', 'Start minute', 'End minute', 'Duration min', 'Team A', 'Team B', 'Score', 'Mean Pairwise Game Difference', 'Mean Pairwise Skill Gap', 'Team Skill Difference',
    ...OBJECTIVES.map(o => `${o} points`), 'Formula configuration'], ...rows]))
}

export const exportArrivals = (session: SessionState) => {
  const headers = [
    'Player', 'Arrival minute', 'Minimum TotalGames', 'Additional MissedGames', 'Total MissedGames',
    'TotalGames after arrival', 'Priority activated minute', 'Priority removed minute',
    'First match court', 'First match generation', 'First match start minute',
  ]
  const rows = session.arrivals.map(record => [
    record.playerId, record.arrivedAt, record.minimumTotalGames, record.additionalMissedGames,
    record.missedGames, record.totalGames, record.priorityActivatedAt, record.priorityRemovedAt,
    record.firstMatch?.courtId, record.firstMatch?.generationNumber, record.firstMatch?.startedAt,
  ])
  saveFile('smart-queue-arrivals.csv', csv([headers, ...rows]))
}
