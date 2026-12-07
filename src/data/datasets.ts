import type { Config, Dataset } from '../domain/types'

const initials: Array<[string, number]> = [
  ['Lester', 3], ['Moi', 2], ['Lara', 2], ['Marc', 6], ['Lloyd', 6],
  ['David', 4], ['Kim', 4], ['Fluke', 4], ['Ciara', 3], ['Kevin', 4],
  ['Xian', 3], ['Nina', 5], ['Paolo', 5], ['Sofia', 1], ['Arvin', 7],
  ['Bea', 2], ['Joel', 5], ['Maya', 3], ['Enzo', 6], ['Rina', 1],
]
export const thesisDataset: Dataset = {
  id: 'thesis-20',
  name: '20-player calibration roster',
  description: '17 punctual arrivals, 2 entries after match 2, and 1 after match 4. Skill levels S1–S7.',
  players: initials.map(([name, skill], i) => ({
    id: `P${String(i + 1).padStart(2, '0')}`,
    name,
    skill,
    order: i + 1,
    arrivalMinute: 0,
    afterGames: i === 17 || i === 18 ? 4 : i === 19 ? 7 : null,
  })),
  durations: {
    1: [15, 18, 12, 21, 16, 14, 20, 17, 13, 19],
    2: [18, 13, 16, 20],
  },
}
export const staggeredDataset: Dataset = {
  id: 'staggered-20',
  name: '20-player staggered arrivals',
  description: 'A sensitivity scenario with minute-based arrivals, plus 3 arrivals after match milestones.',
  players: thesisDataset.players.map((p, i) => ({ ...p, arrivalMinute: p.afterGames === null ? [0, 0, 0, 0, 0, 0, 3, 3, 5, 5, 7, 9, 10, 12, 14, 16, 20][i] : 0 })),
  durations: {
    1: [15, 18, 12, 21, 16, 14, 20, 17, 13, 19],
    2: [18, 13, 16, 20],
  },
}
export const DEFAULT_DATASETS = [thesisDataset, staggeredDataset]

export const defaultConfig: Config = {
  weights: { game: 15, waiting: 30, skill: 25, balance: 15, teammate: 10, opponent: 5 },
  waitCurrentWeight: 0.7,
  layers: [
    { gameGap: 0, skillGap: 1 },
    { gameGap: 0, skillGap: 2 },
    { gameGap: 1, skillGap: 2 },
    { gameGap: 1, skillGap: 3 },
    { gameGap: 1, skillGap: 4 },
    { gameGap: 2, skillGap: 6 },
  ],
  candidateLimit: 0,
  scoringMode: 'weighted',
  gameFormula: 'inverse', gameSensitivity: 1, gameScale: 2,
  waitFormula: 'mean',
  skillFormula: 'linear', skillSensitivity: 1,
  balanceFormula: 'linear', balanceSensitivity: 1,
  diversityFormula: 'inverse', teammateSensitivity: 1, opponentSensitivity: 1, diversityScale: 2,
}
