/* Offline, dependency-minimal TypeScript test runner.
 * Node's CommonJS resolver is taught to transpile only local .ts files.
 */
const fs = require('fs')
const ts = require('../node_modules/typescript')
require.extensions['.ts'] = (module, filename) => {
  const input = fs.readFileSync(filename, 'utf8')
  const result = ts.transpileModule(input, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  module._compile(result.outputText, filename)
}
const assert = require('node:assert/strict')
const engine = require('../src/domain/engine.ts')
const { defaultConfig, thesisDataset, staggeredDataset } = require('../src/data/datasets.ts')
const copy = v => structuredClone(v)
let tests = 0
const test = (name, work) => {
  try { work(); tests++; console.log('PASS',name) }
  catch (error) { console.error('FAIL',name); throw error }
}
const near = (actual, expected, tolerance = .00001) => assert.ok(Math.abs(actual-expected)<tolerance, `${actual} != ${expected}`)

test('dataset has 17 initial, two after 2 games, one after 4 games',()=>{
  const s=engine.createSession(thesisDataset)
  assert.equal(Object.values(s.players).filter(p=>p.present).length,17)
  assert.equal(Object.values(s.players).filter(p=>p.afterGames===2).length,2)
  assert.equal(Object.values(s.players).filter(p=>p.afterGames===4).length,1)
})
test('seven eligibility layers follow the thesis order', () => {
  assert.deepEqual(defaultConfig.layers.map(layer => [layer.gameGap, layer.skillGap]), [
    [0, 1], [0, 2], [1, 1], [1, 2], [1, 3], [1, 4], [2, 6],
  ])
  assert.equal(engine.configValid(defaultConfig), true)
})

const relaxationSession = (targetGames, targetSkill) => {
  const session = engine.createSession(thesisDataset)
  for (const player of Object.values(session.players)) {
    player.present = ['P01', 'P02', 'P03', 'P04'].includes(player.id)
    player.skill = 1
  }
  session.players.P04.games = targetGames
  session.players.P04.skill = 1 + targetSkill
  return session
}

test('each threshold stops the search at its first successful layer', () => {
  const cases = [[0, 1], [0, 2], [1, 1], [1, 2], [1, 3], [1, 4], [2, 6]]
  for (const [index, [games, skill]] of cases.entries()) {
    const generation = engine.evaluateGeneration(relaxationSession(games, skill), defaultConfig)
    assert.ok(generation)
    assert.equal(generation.usedLayer, index + 1)
    assert.deepEqual(generation.layerTraces.map(layer => layer.index),
      Array.from({ length: index + 1 }, (_, i) => i + 1))
    assert.ok(generation.layerTraces.slice(0, -1).every(layer => !layer.accepted && layer.cumulativeCount === 2))
    assert.equal(generation.layerTraces.at(-1).cumulativeCount, 3)
    assert.equal(generation.layerTraces.at(-1).accepted, true)
    assert.equal(generation.candidates.length, 3)
  }
})

test('Layer 3 retains Layer 2 admissions when its skill threshold narrows', () => {
  const session = relaxationSession(0, 2)
  session.players.P03.missedGames = 1
  session.players.P03.skill = 2
  session.players.P05.present = true
  session.players.P05.games = 1
  session.players.P05.skill = 3

  const generation = engine.evaluateGeneration(session, defaultConfig)
  assert.ok(generation)
  assert.equal(generation.baseId, 'P01')
  assert.equal(generation.usedLayer, 3)
  assert.deepEqual(generation.layerTraces.map(layer => [
    layer.matchedCount, layer.newlyAdmittedIds, layer.cumulativeCount,
  ]), [
    [1, ['P02'], 1],
    [2, ['P04'], 2],
    [2, ['P03'], 3],
  ])
  assert.deepEqual(generation.candidateIds, ['P02', 'P04', 'P03'])
  assert.deepEqual(generation.eligiblePartners.find(partner => partner.id === 'P03'), {
    id: 'P03', gameDifference: 1, skillDifference: 1,
  })
  assert.ok(generation.candidates.every(candidate => candidate.players.includes('P04')))
})

test('generation returns no match when Layer 7 leaves fewer than three partners', () => {
  const session = relaxationSession(3, 6)
  assert.equal(engine.evaluateGeneration(session, defaultConfig), null)
  const result = engine.generate(session, defaultConfig)
  assert.equal(result.courts[1].pending, null)
  assert.match(result.message, /No eligible match.*7 layers/)
})
test('game difference averages all six effective-game pairs and supports both normalizations', () => {
  const session = engine.createSession(thesisDataset)
  const match = { teamA: ['P01', 'P02'], teamB: ['P03', 'P04'] }
  session.players.P02.missedGames = 1
  session.players.P03.games = 1
  session.players.P04.games = 2

  const inverse = engine.scoreMatch(match, session, { ...defaultConfig, gameSensitivity: 2 }, 0)
  assert.deepEqual(inverse.gamePairwiseDetails, [
    { a: 'P01', b: 'P02', difference: 1 },
    { a: 'P01', b: 'P03', difference: 1 },
    { a: 'P01', b: 'P04', difference: 2 },
    { a: 'P02', b: 'P03', difference: 0 },
    { a: 'P02', b: 'P04', difference: 1 },
    { a: 'P03', b: 'P04', difference: 1 },
  ])
  assert.equal(inverse.averageGameDifference, 1)
  assert.equal(inverse.components.game.raw, 1)
  near(inverse.components.game.normalized, 1 / 3)
  near(inverse.components.game.points, defaultConfig.weights.game / 3)

  const linearConfig = { ...defaultConfig, gameFormula: 'linear', gameScale: 4 }
  const linear = engine.scoreMatch(match, session, linearConfig, 0)
  near(linear.components.game.normalized, 0.75)
  near(linear.components.game.points, defaultConfig.weights.game * 0.75)
  const clamped = engine.scoreMatch(match, session, { ...linearConfig, gameScale: 0.5 }, 0)
  assert.equal(clamped.components.game.normalized, 0)
})

test('eligibility uses the base-player gap and fairness-first ranks by the roster mean', () => {
  const session = engine.createSession(thesisDataset)
  const effectiveCounts = { P01: 0, P02: 0, P03: 0, P04: 1, P05: 1, P06: 2 }
  for (const player of Object.values(session.players)) {
    player.present = Object.hasOwn(effectiveCounts, player.id)
    player.games = effectiveCounts[player.id] ?? 0
    player.skill = 1
  }

  const generation = engine.evaluateGeneration(session, {
    ...defaultConfig,
    scoringMode: 'fairness-first',
    gameFormula: 'linear',
    gameScale: 0.5,
  })
  assert.ok(generation)
  assert.equal(generation.baseId, 'P01')
  assert.equal(generation.usedLayer, 3)
  assert.deepEqual(generation.candidateIds, ['P02', 'P03', 'P04', 'P05'])
  assert.deepEqual(generation.excluded.find(player => player.id === 'P06'), {
    id: 'P06',
    reason: 'Outside game-gap threshold',
  })
  assert.deepEqual(generation.candidates.map(candidate => candidate.averageGameDifference), [
    ...Array(6).fill(0.5),
    ...Array(6).fill(2 / 3),
  ])
})
test('all scored arrangements contain four distinct players and exactly three team permutations per group',()=>{
  const s=engine.generate(engine.createSession(thesisDataset), defaultConfig)
  assert.ok(s.courts[1].pending)
  const g=s.courts[1].pending
  assert.ok(g.candidates.length>0)
  assert.equal(g.candidates.length,new Set(g.candidates.map(x=>x.groupKey)).size*3)
  for(const c of g.candidates){ assert.equal(new Set(c.players).size,4); assert.ok(c.players.includes(g.baseId)); assert.ok(c.score>=0&&c.score<=100.00001) }
})
test('pairwise skill score uses 6 relationships and a fixed maximum of 24',()=>{
  const d=copy(thesisDataset)
  const s=engine.createSession(d)
  const a=engine.scoreMatch({teamA:['P01','P02'],teamB:['P03','P06']},s,defaultConfig,11)
  assert.equal(a.pairwiseDetails.length,6)
  assert.equal(a.pairwiseSum,7)
  near(a.components.skill.normalized,17/24)
  assert.equal(a.teamDifference,1)
  near(a.components.balance.normalized,11/12)
  const b=engine.scoreMatch({teamA:['P01','P02'],teamB:['P03','P09']},s,defaultConfig,11)
  assert.equal(b.pairwiseSum,4)
  near(b.components.skill.normalized,20/24)
  assert.equal(b.teamDifference,0)
  near(b.components.balance.normalized,1)
})
test('no matchup history gives 100% teammate and opponent diversity',()=>{
  const s=engine.createSession(thesisDataset)
  const c=engine.scoreMatch({teamA:['P01','P02'],teamB:['P03','P06']},s,defaultConfig,11)
  assert.equal(c.components.teammate.normalized,1)
  assert.equal(c.components.opponent.normalized,1)
  assert.equal(c.teammateDetails.length,2)
  assert.equal(c.opponentDetails.length,4)
})
test('repeated matchup reduces diversity after match end',()=>{
  let s=engine.generate(engine.createSession(thesisDataset),defaultConfig)
  s=engine.sendToPlay(s, thesisDataset)
  const match=s.courts[1].active.match
  s=engine.endGame(s)
  const c=engine.scoreMatch(match,s,defaultConfig,10)
  assert.equal(c.teamCount,2)
  assert.equal(c.opponentCount,4)
  near(c.components.teammate.normalized,1/2)
  near(c.components.opponent.normalized,1/2)
})
test('clock advances only on a finish event and Court 1 duration sequence wraps',()=>{
  let s=engine.createSession(thesisDataset)
  assert.equal(s.minute,0)
  s=engine.generate(s,defaultConfig)
  assert.equal(s.minute,0)
  s=engine.generate(s,defaultConfig)
  assert.equal(s.minute,0)
  for(let i=0;i<11;i++){
    assert.ok(s.courts[1].pending,`No pending game ${i+1}`)
    s=engine.sendToPlay(s, thesisDataset)
    assert.ok(s.courts[1].active)
    assert.equal(s.minute,thesisDataset.durations[1].slice(0,i).reduce((a,b)=>a+b,0))
    s=engine.endGame(s)
    if(i<10) assert.equal(s.minute,thesisDataset.durations[1].slice(0,i+1).reduce((a,b)=>a+b,0))
    s=engine.generate(s,defaultConfig)
  }
  assert.equal(s.minute,thesisDataset.durations[1].reduce((a,b)=>a+b,0)+thesisDataset.durations[1][0])
})
test('late arrivals enter after games 2 and 4; waiting intervals update from simulated clock',()=>{
  let s=engine.createSession(thesisDataset)
  for(let n=1;n<=4;n++) {
    s=engine.sendToPlay(engine.generate(s,defaultConfig), thesisDataset)
    s=engine.endGame(s)
    if(n===1){
      const selected=s.history[0].selectedCandidate.players
      for(const id of selected){ assert.equal(s.players[id].games,1); assert.equal(engine.currentWait(s.players[id],s.minute),0); assert.deepEqual(s.players[id].completedWaits,[0]) }
      for(const p of Object.values(s.players).filter(p=>p.present&&!selected.includes(p.id))) near(engine.currentWait(p,s.minute),15)
    }
    if(n===2){assert.equal(s.players.P18.present,true);assert.equal(s.players.P19.present,true);assert.equal(s.players.P20.present,false); assert.equal(s.players.P18.arrivedAt,s.minute)}
  }
  assert.equal(s.players.P20.present,true)
  assert.equal(s.completedGames,4)
  assert.equal(s.history.length,4)
})
test('staggered arrival only accumulates bench time after actual arrival minute',()=>{
  let s=engine.createSession(staggeredDataset)
  s=engine.endGame(engine.sendToPlay(engine.generate(s,defaultConfig), staggeredDataset))
  assert.equal(s.minute,15)
  assert.equal(s.players.P07.arrivedAt,3)
  near(engine.currentWait(s.players.P07,s.minute),12)
  assert.equal(s.players.P17.present,false)
})
test('weight validation catches totals outside 100',()=>{
  assert.equal(engine.configValid(defaultConfig),true)
  const invalid=copy(defaultConfig)
  invalid.weights.skill=35
  assert.equal(engine.configValid(invalid),false)
})

test('Lester/Moi/Lara examples reproduce the agreed 6-objective score comparison',()=>{
  const s=engine.createSession(thesisDataset)
  const ws={P01:11,P02:11,P03:11,P06:7,P09:1}
  for (const [id,w] of Object.entries(ws)) s.players[id].completedWaits=[w/.3]
  for(const id of ['P01','P02','P03']) s.players[id].games=2
  for(const id of ['P06','P09']) s.players[id].games=3
  const a=engine.scoreMatch({teamA:['P01','P02'],teamB:['P03','P06']},s,defaultConfig,11)
  const b=engine.scoreMatch({teamA:['P01','P02'],teamB:['P03','P09']},s,defaultConfig,11)
  near(a.score, 82.76515151515152)
  near(b.score, 83.78787878787878)
  assert.ok(b.score>a.score)
})
test('normalization respects absolute S1–S7 theoretical bounds',()=>{
  const s=engine.createSession(thesisDataset)
  s.players.P01.skill=1;s.players.P02.skill=1;s.players.P03.skill=7;s.players.P04.skill=7
  const c=engine.scoreMatch({teamA:['P01','P02'],teamB:['P03','P04']},s,defaultConfig,0)
  assert.equal(c.pairwiseSum,24)
  assert.equal(c.teamDifference,12)
  assert.equal(c.components.skill.normalized,0)
  assert.equal(c.components.balance.normalized,0)
})
test('adjusting weights re-evaluates the same frozen simulation instant',()=>{
  const s=engine.generate(engine.createSession(thesisDataset),defaultConfig)
  const another=copy(defaultConfig)
  another.weights.waiting=10
  another.weights.skill=30
  const t=engine.generate(s,another)
  assert.equal(t.minute,s.minute)
  assert.equal(t.completedGames,0)
  assert.equal(t.courts[1].pending.usedLayer,s.courts[1].pending.usedLayer)
  assert.equal(t.courts[1].pending.candidates.length,s.courts[1].pending.candidates.length)
})

test('the default dataset can start both courts at minute zero', () => {
  let session = engine.createSession(thesisDataset)
  for (const courtId of [1, 2]) {
    session = engine.sendToPlay(engine.generate(session, defaultConfig, courtId), thesisDataset, courtId)
    assert.ok(session.courts[courtId].active)
  }

  assert.equal(session.minute, 0)
  const activePlayers = [1, 2].flatMap(courtId => session.courts[courtId].active.selectedCandidate.players)
  assert.equal(new Set(activePlayers).size, 8)
  assert.equal(engine.nextFinish(session), thesisDataset.durations[1][0])
})

test('two courts reserve disjoint rosters and finish on the shared clock', () => {
  const dataset = { ...thesisDataset, durations: { 1: [12, 10], 2: [18, 13] } }
  let session = engine.createSession(dataset)
  for (const player of Object.values(session.players)) player.skill = 1
  session = engine.generate(session, defaultConfig, 1)
  session = engine.generate(session, defaultConfig, 2)
  const court1 = session.courts[1].pending
  const court2 = session.courts[2].pending
  assert.ok(court1 && court2)
  const firstRoster = court1.candidates[0].players
  const secondRoster = court2.candidates[0].players
  assert.ok(court2.candidates.every(candidate => candidate.players.every(id => !firstRoster.includes(id))))
  const conflicting = court1.candidates.find(candidate => candidate.players.some(id => secondRoster.includes(id)))
  assert.ok(conflicting)
  assert.equal(engine.chooseCandidate(session, conflicting.id, 1), session)

  session = engine.sendToPlay(session, dataset, 1)
  session = engine.sendToPlay(session, dataset, 2)
  const waitingPlayer = Object.values(session.players).find(player =>
    player.present && !firstRoster.includes(player.id) && !secondRoster.includes(player.id))
  assert.equal(session.minute, 0)
  assert.equal(session.courts[1].active.finishesAt, 12)
  assert.equal(session.courts[2].active.finishesAt, 18)

  session = engine.endGame(session)
  assert.equal(session.minute, 12)
  assert.equal(session.completedGames, 1)
  assert.equal(session.courts[1].active, null)
  assert.equal(session.courts[2].active.finishesAt, 18)
  assert.equal(engine.nextDuration(session, dataset, 1), 10)
  assert.equal(engine.nextDuration(session, dataset, 2), 18)
  assert.equal(engine.currentWait(session.players[secondRoster[0]], 12), 0)
  assert.equal(engine.currentWait(session.players[waitingPlayer.id], 12), 12)
  assert.equal(session.players.P18.present, false)

  session = engine.generate(session, defaultConfig, 1)
  assert.ok(session.courts[1].pending.candidates.every(candidate =>
    candidate.players.every(id => !secondRoster.includes(id))))
  session = engine.sendToPlay(session, dataset, 1)
  assert.equal(session.courts[1].active.finishesAt, 22)
  assert.deepEqual(session.players[waitingPlayer.id].completedWaits, [12])

  session = engine.endGame(session)
  assert.equal(session.minute, 18)
  assert.equal(session.completedGames, 2)
  assert.equal(session.courts[1].active.finishesAt, 22)
  assert.equal(engine.nextDuration(session, dataset, 2), 13)
  assert.equal(session.players.P18.arrivedAt, 18)
  assert.equal(session.players.P19.arrivedAt, 18)
  assert.equal(session.players.P20.present, false)
  assert.equal(engine.currentWait(session.players[secondRoster[0]], 18), 0)
  assert.deepEqual(session.players[secondRoster[0]].completedWaits, [0])

  session = engine.sendToPlay(engine.generate(session, defaultConfig, 2), dataset, 2)
  assert.equal(session.courts[2].active.finishesAt, 31)
  session = engine.endGame(session)
  assert.equal(session.minute, 22)
  assert.equal(engine.nextDuration(session, dataset, 1), 12)
  session = engine.endGame(session)
  assert.equal(session.minute, 31)
  assert.equal(engine.nextDuration(session, dataset, 2), 18)
  assert.equal(session.players.P20.arrivedAt, 31)
  assert.deepEqual(session.history.map(match => [match.courtId, match.startedAt, match.endedAt]), [
    [1, 0, 12], [2, 0, 18], [1, 12, 22], [2, 18, 31],
  ])
})

test('simultaneous finishes update both rosters before game-triggered arrivals', () => {
  const dataset = {
    ...thesisDataset,
    players: thesisDataset.players.filter(player => player.order <= 8 || player.afterGames !== null)
      .map(player => ({ ...player, skill: 1 })),
    durations: { 1: [12, 10], 2: [12, 13] },
  }
  let session = engine.createSession(dataset)
  for (const courtId of [1, 2]) {
    session = engine.sendToPlay(engine.generate(session, defaultConfig, courtId), dataset, courtId)
    assert.ok(session.courts[courtId].active)
  }

  session = engine.endGame(session)
  assert.equal(session.minute, 12)
  assert.equal(session.completedGames, 2)
  assert.deepEqual(session.history.map(match => [match.courtId, match.index, match.endedAt]), [
    [1, 1, 12], [2, 2, 12],
  ])
  for (const courtId of [1, 2]) {
    assert.equal(session.courts[courtId].active, null)
    assert.equal(session.courts[courtId].durationIndex, 1)
  }
  for (const player of Object.values(session.players).filter(player => player.afterGames === null)) {
    assert.equal(player.games, 1)
    assert.equal(player.benchSince, 12)
    assert.deepEqual(player.completedWaits, [0])
  }
  for (const id of ['P18', 'P19']) {
    assert.equal(session.players[id].arrivedAt, 12)
    assert.equal(session.players[id].games, 0)
    assert.equal(session.players[id].missedGames, 1)
    assert.equal(session.players[id].isLatePriority, true)
  }
  const arrivals = session.arrivals.filter(record => ['P18', 'P19'].includes(record.playerId))
  assert.deepEqual(arrivals.map(record => [record.minimumTotalGames, record.additionalMissedGames, record.priorityActivatedAt]), [
    [1, 1, 12], [1, 1, 12],
  ])
  assert.equal(session.players.P20.present, false)

  const generated = engine.generate(session, defaultConfig, 1)
  const pending = generated.courts[1].pending
  assert.ok(pending)
  assert.equal(pending.baseId, 'P18')
  assert.equal(pending.baseIsLatePriority, true)
  assert.equal(generated.players.P18.isLatePriority, true)

  const canceled = engine.cancelPending(generated, 1)
  assert.equal(canceled.courts[1].pending, null)
  assert.equal(canceled.players.P18.isLatePriority, true)
  assert.equal(canceled.arrivals.find(record => record.playerId === 'P18').firstMatch, null)
  const regenerated = engine.generate(canceled, defaultConfig, 1)
  const started = engine.sendToPlay(regenerated, dataset, 1)
  assert.equal(started.players.P18.isLatePriority, false)
  assert.equal(started.players.P18.missedGames, 1)
  assert.equal(started.players.P18.games, 0)
  const record = started.arrivals.find(item => item.playerId === 'P18')
  assert.equal(record.priorityRemovedAt, 12)
  assert.deepEqual(record.firstMatch, {
    courtId: 1, generationNumber: regenerated.courts[1].pending.number, startedAt: 12,
  })
  const finished = engine.endGame(started)
  assert.equal(finished.players.P18.games, 1)
  assert.equal(finished.players.P18.missedGames, 1)
  assert.equal(engine.effectiveGames(finished.players.P18), 2)
})

test('TotalGames is derived from actual and missed games', () => {
  assert.equal(engine.effectiveGames({ games: 2, missedGames: 3 }), 5)
})

test('minute arrivals use the snapshot at their timestamp and add to existing missed games', () => {
  const dataset = { ...thesisDataset, durations: { 1: [10], 2: [20] } }
  let session = engine.createSession(dataset)
  for (const player of Object.values(session.players)) {
    player.skill = 1
    if (player.present) player.games = 3
  }
  Object.assign(session.players.P18, { afterGames: null, arrivalMinute: 5, games: 1, missedGames: 1 })
  Object.assign(session.players.P19, { afterGames: null, arrivalMinute: 5, games: 4, missedGames: 2 })
  session = engine.sendToPlay(engine.generate(session, defaultConfig, 1), dataset, 1)
  const firstRoster = session.courts[1].active.selectedCandidate.players
  for (const player of Object.values(session.players)) {
    if (player.present && !firstRoster.includes(player.id)) player.games = 4
  }
  session = engine.generate(session, defaultConfig, 2)
  assert.ok(session.courts[2].pending)
  session = engine.endGame(session)

  const [first, second] = session.arrivals.filter(record => record.arrivedAt === 5)
  assert.deepEqual([first.minimumTotalGames, second.minimumTotalGames], [3, 3])
  assert.deepEqual([first.additionalMissedGames, second.additionalMissedGames], [1, 0])
  assert.deepEqual([first.missedGames, second.missedGames], [2, 2])
  assert.deepEqual([first.totalGames, second.totalGames], [3, 6])
  assert.equal(session.players.P18.isLatePriority, true)
  assert.equal(session.players.P19.isLatePriority, false)
  assert.equal(engine.currentWait(session.players.P18, session.minute), 5)
})

test('late priority wins base selection even when regular players have fewer TotalGames', () => {
  const session = relaxationSession(0, 0)
  session.players.P04.missedGames = 1
  session.players.P04.isLatePriority = true
  assert.equal(engine.sortedQueue(session, defaultConfig)[0].id, 'P04')
  const generation = engine.evaluateGeneration(session, defaultConfig)
  assert.equal(generation.baseId, 'P04')
  assert.equal(generation.usedLayer, 3)
  assert.ok(generation.eligiblePartners.every(player => player.gameDifference === 1))
})

test('an unmatchable priority player is logged and the next compatible base can play', () => {
  const session = relaxationSession(0, 0)
  Object.assign(session.players.P05, { present: true, missedGames: 5, skill: 1, isLatePriority: true })
  const generated = engine.generate(session, defaultConfig, 2)
  const pending = generated.courts[2].pending
  assert.equal(pending.baseId, 'P01')
  assert.deepEqual(pending.skippedPriorityPlayers, [{ id: 'P05', eligibleCount: 0 }])
  assert.equal(generated.players.P05.isLatePriority, true)
  assert.equal(generated.players.P05.missedGames, 5)
  assert.ok(pending.candidates.every(candidate => !candidate.players.includes('P05')))
  const started = engine.sendToPlay(generated, thesisDataset, 2)
  const failed = engine.generate(started, defaultConfig, 1)
  assert.equal(failed.courts[1].pending, null)
  assert.deepEqual(failed.courts[1].skippedPriorityPlayers, [{ id: 'P05', eligibleCount: 0 }])
})

console.log(`\n${tests} tests passed.`)
