import { useEffect, useMemo, useState } from 'react'
import { Activity, AlertCircle, ArrowRight, CheckCircle2, ChevronDown, ChevronRight, Clock3, Download, FileDown, Info, ListOrdered, Play, RotateCcw, Search, Sparkles, TimerReset, UsersRound } from 'lucide-react'
import { assignmentOf, averageWait, canChooseCandidate, currentWait, effectiveGames, equityMetrics, nextDuration, nextFinish, sortedQueue, statusOf, waitingScore } from '../domain/engine'
import type { Config, CourtId, Dataset, SessionState } from '../domain/types'
import { COURT_IDS, OBJECTIVES } from '../domain/types'
import { exportArrivals, exportCandidates, exportHistoryCSV, exportTrace } from '../utils/export'
import { ScorePanel } from '../components/ScorePanel'

interface Props {
  session: SessionState
  config: Config
  dataset: Dataset
  onGenerate: (courtId: CourtId) => void
  onSend: (courtId: CourtId) => void
  onEnd: () => void
  onCancel: (courtId: CourtId) => void
  onReset: () => void
  onChoose: (courtId: CourtId, id: string) => void
  onGoConfig: () => void
}
const fmt = (n: number) => Number(n.toFixed(1)).toString()
const minClock = (minute: number) => {
  const totalSeconds = Math.round(minute * 60)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor(totalSeconds / 60) % 60
  const seconds = totalSeconds % 60
  return (seconds ? [hours, minutes, seconds] : [hours, minutes])
    .map(value => String(value).padStart(2, '0')).join(':')
}

export function QueuePage({ session, config, dataset, onGenerate, onSend, onEnd, onCancel, onReset, onChoose, onGoConfig }: Props) {
  const [inspectCourt, setInspectCourt] = useState<CourtId>(1)
  const [inspectGame, setInspectGame] = useState<number | null>(null)
  const [inspectId, setInspectId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [showRows, setShowRows] = useState(15)
  const [showExcluded, setShowExcluded] = useState(false)
  const [showHistory, setShowHistory] = useState(true)
  const [showFactorColumns, setShowFactorColumns] = useState(true)
  const [decisionDetails, setDecisionDetails] = useState(true)
  const queue = useMemo(() => sortedQueue(session, config), [session, config])
  const present = Object.values(session.players).filter(p => p.present).length
  const metrics = equityMetrics(session)
  const inspectedCourt = session.courts[inspectCourt]
  const historyMatch = session.history.find(match => match.index === inspectGame)
  const pending = !historyMatch && inspectedCourt.pending
  const generation = historyMatch?.generation ?? inspectedCourt.pending ?? inspectedCourt.active?.generation ??
    session.history.filter(match => match.courtId === inspectCourt).at(-1)?.generation
  const selected = generation?.candidates.find(c => c.id === generation.selectedId)
  const inspected = generation?.candidates.find(c => c.id === inspectId) ?? selected
  const liveCandidate = inspected
  const comparison = (generation?.candidates ?? []).filter(c => {
    if (!search.trim()) return true
    const query = search.toLowerCase().trim()
    return [...c.players.map(id => session.players[id].name), ...c.players, c.id].some(s => s.toLowerCase().includes(query))
  })
  useEffect(() => { setInspectId(null); setShowRows(15) }, [generation?.number, generation?.atMinute, generation?.candidates])
  const name = (id: string) => session.players[id]?.name ?? id
  const winningRank = generation ? generation.candidates.findIndex(c => c.id === inspected?.id) + 1 : undefined
  const finish = nextFinish(session)
  const lateArrivals = session.arrivals.filter(record => record.arrivedAt > 0)
  const skippedPriorityPlayers = !historyMatch && inspectedCourt.skippedPriorityPlayers.length
    ? inspectedCourt.skippedPriorityPlayers
    : generation?.skippedPriorityPlayers ?? []
  const inspect = (courtId: CourtId, gameIndex: number | null = null) => {
    setInspectCourt(courtId)
    setInspectGame(gameIndex)
    setInspectId(null)
    setSearch('')
  }
  return <div className="page-body">
    <div className="page-heading"><div><div className="eyebrow">EXPERIMENTAL SIMULATION · TWO COURTS</div><h1>Queue Simulator</h1><p>Generate a match, investigate the score, simulate a game, and observe each player’s next waiting priority.</p></div><button className="button button-outline" onClick={onGoConfig}><Sparkles size={16}/> Adjust formula <ArrowRight size={15}/></button></div>
    <div className="metric-grid">
      <div className="metric-card"><div className="metric-icon icon-blue"><Clock3 size={20}/></div><div><span>Simulation clock</span><strong>{minClock(session.minute)}</strong><small>{session.minute} min elapsed</small></div></div>
      <div className="metric-card"><div className="metric-icon icon-violet"><Activity size={20}/></div><div><span>Games finished</span><strong>{session.completedGames}</strong><small>Across both courts</small></div></div>
      <div className="metric-card"><div className="metric-icon icon-green"><UsersRound size={20}/></div><div><span>Players present</span><strong>{present}<em> / {dataset.players.length}</em></strong><small>{dataset.players.length - present} scheduled to arrive</small></div></div>
      <div className="metric-card"><div className="metric-icon icon-amber"><TimerReset size={20}/></div><div><span>Next finish</span><strong>{Number.isFinite(finish) ? minClock(finish) : '—'}</strong><small>Shared simulation clock</small></div></div>
    </div>

    <div className="actionbar">
      <button className="button button-success" disabled={!Number.isFinite(finish)} onClick={onEnd}>
        <CheckCircle2 size={17}/> Advance to Next Finish
      </button>
      <button className="button button-outline" onClick={() => { inspect(1); onReset() }}><RotateCcw size={16}/> Reset</button>
      <div className="action-spacer"/>
      <button className="button button-ghost compact" onClick={() => exportTrace(session, config, dataset)} title="Download complete session state with formula snapshots"><FileDown size={17}/> Trace JSON</button>
    </div>
    <div className="notice notice-info"><Info size={17}/>{session.message}</div>

    <div className="court-grid">
      {COURT_IDS.map(courtId => {
        const { active, pending } = session.courts[courtId]
        const candidate = pending?.candidates.find(item => item.id === pending.selectedId)
        const match = active?.match ?? candidate?.match
        const duration = active?.duration ?? nextDuration(session, dataset, courtId)
        const finishAt = active?.finishesAt ?? session.minute + duration
        const formulaChanged = pending && JSON.stringify(pending.config) !== JSON.stringify(config)
        return (
          <section className="panel court-panel" key={courtId}>
            <div className="panel-topline">
              <h2>Court {courtId}</h2>
              <span className={`chip ${active ? 'chip-positive' : pending ? 'chip-warning' : 'chip-muted'}`}>
                {active ? 'Playing' : pending ? 'Awaiting dispatch' : 'Available'}
              </span>
            </div>
            {match ? (
              <div className="court-content">
                {([match.teamA, match.teamB] as const).map((ids, index) => (
                  <div className="court-side" key={index}>
                    <div className="court-team-label">TEAM {index === 0 ? 'A' : 'B'}</div>
                    {ids.map(id => (
                      <div className="court-player" key={id}>
                        <strong>{name(id)}</strong><span>S{session.players[id].skill}</span>
                      </div>
                    ))}
                    <small>Total skill: {ids.reduce((sum, id) => sum + session.players[id].skill, 0)}</small>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-court">
                <div className="empty-court-icon"><UsersRound size={27}/></div>
                <h3>Ready for a match</h3>
              </div>
            )}
            <div className="court-status">
              <span>{active ? 'Match duration' : 'Next duration'} {duration} min</span>
              <strong>{active ? 'Finishes' : 'Finish if started now'} {minClock(finishAt)}</strong>
            </div>
            {formulaChanged && <p className="hint">Formula changed. Re-evaluate this roster before dispatch.</p>}
            <div className="court-actions">
              <button className="button button-primary" disabled={!!active} onClick={() => {
                inspect(courtId)
                onGenerate(courtId)
              }}>
                <Sparkles size={16}/> {pending ? 'Re-evaluate roster' : 'Generate Match'}
              </button>
              <button className="button button-soft" disabled={!candidate || !!formulaChanged} onClick={() => onSend(courtId)}>
                <Play size={16}/> Send to Play
              </button>
              {pending && (
                <button className="button button-outline" onClick={() => onCancel(courtId)}>
                  Cancel pending match
                </button>
              )}
              <button className="button button-outline" aria-pressed={inspectCourt === courtId && !inspectGame} onClick={() => inspect(courtId)}>
                Inspect Court {courtId}
              </button>
            </div>
          </section>
        )
      })}
    </div>

    <section className="panel mechanics-panel session-pulse">
        <div className="panel-topline"><div><div className="eyebrow">RESEARCH METRICS</div><h2>Session pulse</h2></div><span className="chip chip-muted">Actual games only</span></div>
        <div className="pulse-grid">
          <div><span>Participation Gini ↓</span><strong>{metrics.gini.toFixed(3)}</strong><small>0 = equal games played</small></div>
          <div><span>Avg. completed wait</span><strong>{fmt(metrics.avgWait)} min</strong><small>Completed bench intervals</small></div>
          <div><span>Longest completed wait</span><strong>{fmt(metrics.maxWait)} min</strong><small>Minutes on the bench</small></div>
          <div><span>Wait variance</span><strong>{metrics.varianceWait.toFixed(1)}</strong><small>Minutes² across completed waits</small></div>
          <div><span>Avg. team skill difference</span><strong>{fmt(metrics.avgTeamDiff)}</strong><small>Across completed matches</small></div>
          <div><span>Avg. skill dispersion</span><strong>{fmt(metrics.avgSkillDispersion)}</strong><small>4-player standard deviation</small></div>
          <div><span>Teammate repeats</span><strong>{metrics.teammateRepeats}</strong><small>Additional occurrences after first</small></div>
          <div><span>Opponent repeats</span><strong>{metrics.opponentRepeats}</strong><small>Additional occurrences after first</small></div>
        </div>
        <div className="pulse-foot"><Activity size={16}/><span>Recorded completed wait intervals are separate from currently growing bench waits. Repeated pairings are counted only after match completion.</span></div>
      </section>

    <div className="workspace-grid">
      <section className="panel players-panel">
        <div className="panel-topline"><div><div className="eyebrow">PLAYER STATE · SORTED BY PRIORITY</div><h2>Queue & attendance</h2></div><span className="chip chip-muted">{queue.filter(player => statusOf(session, player.id) === 'Waiting').length} available</span></div>
        <div className="table-scroll">
          <table className="data-table players-table">
            <thead>
              <tr>
                <th>Player</th><th>GamesPlayed</th><th>MissedGames</th><th>TotalGames</th>
                <th>Current wait</th><th>Avg. wait</th><th>WS</th><th>Status</th><th>Late Priority</th>
              </tr>
            </thead>
            <tbody>
              {[...queue, ...Object.values(session.players).filter(player =>
                !player.present || statusOf(session, player.id) === 'Playing')].map(player => {
                const status = statusOf(session, player.id)
                const assignment = assignmentOf(session, player.id)
                const onBench = player.present && status !== 'Playing'
                return (
                  <tr key={player.id} className={status === 'Pending' ? 'row-pending' : undefined}>
                    <td>
                      <div className="player-cell">
                        <span className={`skill-mark skill-${player.skill}`}/>
                        <div><strong>{player.name}</strong><small>{player.id} · S{player.skill} · #{player.order}</small></div>
                      </div>
                    </td>
                    <td>{player.games}</td>
                    <td>{player.missedGames}</td>
                    <td>{effectiveGames(player)}</td>
                    <td>{onBench ? `${fmt(currentWait(player, session.minute))}m` : '—'}</td>
                    <td>{player.completedWaits.length ? `${fmt(averageWait(player))}m` : '—'}</td>
                    <td><strong>{onBench ? waitingScore(player, session.minute, config).toFixed(1) : '—'}</strong></td>
                    <td>
                      <span className={`status status-${status.toLowerCase().replace(' ', '-')}`}>
                        {status}{assignment && ` · Court ${assignment.courtId}`}
                      </span>
                    </td>
                    <td>{player.isLatePriority ? <span className="chip chip-warning">Priority</span> : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="table-caption">Late Priority first, then lowest TotalGames, highest Waiting Score, and arrival order.</div>
      </section>
      {liveCandidate ? (
        <ScorePanel
          candidate={liveCandidate}
          players={session.players}
          selected={liveCandidate.id === selected?.id}
          canSelect={!!pending && liveCandidate.id !== selected?.id && canChooseCandidate(session, inspectCourt, liveCandidate)}
          onSelect={() => onChoose(inspectCourt, liveCandidate.id)}
          selectionConflict={!!pending && !canChooseCandidate(session, inspectCourt, liveCandidate)}
          rank={winningRank}
          generation={generation}
        />
      ) : (
        <section className="panel score-panel placeholder-panel">
          <div className="placeholder-image"><ListOrdered size={36}/></div>
          <h2>Decision inspector · Court {inspectCourt}</h2>
          <p>Generate a match to inspect the six-objective score and compare arrangements.</p>
        </section>
      )}
    </div>

    {skippedPriorityPlayers.length > 0 && (
      <section className="panel comparison-panel">
        <h2>Court {inspectCourt} · Skipped priority players</h2>
        <ul>
          {skippedPriorityPlayers.map(player => (
            <li key={player.id}>
              {name(player.id)} reached {player.eligibleCount} of 3 required partners after all seven layers.
              {' '}Late Priority stays active.
            </li>
          ))}
        </ul>
      </section>
    )}

    {generation && <section className="panel comparison-panel">
      <div className="panel-topline"><div><div className="eyebrow">EXPLAINABLE MATCHMAKING</div><h2>Court {generation.courtId} · All candidate combinations</h2><p>{generation.candidates.length} doubles arrangements · {new Set(generation.candidates.map(c => c.groupKey)).size} unique groups of four · {generation.config.scoringMode === 'weighted' ? 'Ranked by composite score' : 'Ranked by mean pairwise game difference, then score'}</p></div><button className="button button-outline" onClick={()=>exportCandidates(generation)}><Download size={16}/> Export comparison CSV</button></div>
      <button className="disclosure" onClick={()=>setDecisionDetails(!decisionDetails)}>{decisionDetails?<ChevronDown size={17}/>:<ChevronRight size={17}/>} Why this base player and relaxation layer?</button>
      {decisionDetails&&<div className="decision-flow">
        <div className="decision-base">
          <span>BASE PLAYER</span>
          <strong>{name(generation.baseId)} · S{session.players[generation.baseId].skill}</strong>
          <small>{generation.baseIsLatePriority ? 'Late Priority active at generation' : 'Regular priority at generation'}</small>
          <small>GamesPlayed {generation.baseGamesPlayed} · MissedGames {generation.baseMissedGames}</small>
          <small>TotalGames {generation.baseEffectiveGames} · WS {generation.baseWaitingScore.toFixed(2)}</small>
          <p>
            {generation.baseIsLatePriority
              ? 'Late Priority put this player ahead of regular players for base selection.'
              : 'Regular bases are ordered by TotalGames, Waiting Score, then arrival order.'}
            {' '}The scoring policy ranks compatible arrangements.
          </p>
        </div>
        <ArrowRight size={19} className="flow-arrow"/>
        <div className="layer-list">
          {generation.config.layers.map((layer, index) => {
            const trace = generation.layerTraces[index]
            return (
              <div className={`layer-pill ${trace?.accepted ? 'layer-success' : ''}`} key={index}>
                <b>Layer {index + 1}</b>
                <span>ΔG ≤ {layer.gameGap} · ΔS ≤ {layer.skillGap}</span>
                {trace ? (
                  <>
                    <span>{trace.matchedCount} matched · {trace.newlyAdmittedIds.length} new</span>
                    <span>Newly admitted: {trace.newlyAdmittedIds.map(name).join(', ') || 'None'}</span>
                    <strong>{trace.cumulativeCount} cumulative · {trace.accepted ? 'First successful layer' : 'Need 3'}</strong>
                  </>
                ) : <span>Not evaluated</span>}
              </div>
            )
          })}
        </div>
      </div>}
      <p className="quiet small">
        {generation.config.scoringMode === 'weighted'
          ? 'The recommendation has the highest composite score.'
          : 'The recommendation has the smallest mean game difference, with composite score breaking ties.'}
        {' '}Exact ties follow arrangement ID.
      </p>
      {decisionDetails && (
        <div className="table-scroll">
          <table className="data-table">
            <caption>
              Eligible pool at minute {generation.atMinute} · {generation.eligiblePartners.length} cumulative · {generation.candidateIds.length} used in scoring
            </caption>
            <thead>
              <tr><th>Player</th><th>TotalGames difference from base</th><th>Skill difference from base</th><th>First admitted</th></tr>
            </thead>
            <tbody>
              {generation.eligiblePartners.map(partner => (
                <tr key={partner.id}>
                  <td>{name(partner.id)}</td>
                  <td>{partner.gameDifference}</td>
                  <td>{partner.skillDifference}</td>
                  <td>Layer {generation.layerTraces.find(layer => layer.newlyAdmittedIds.includes(partner.id))?.index}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <button className="disclosure muted" onClick={()=>setShowExcluded(!showExcluded)}>{showExcluded?<ChevronDown size={17}/>:<ChevronRight size={17}/>} Exclusions ({generation.excluded.length})</button>
      {showExcluded&&<div className="exclusion-grid">{generation.excluded.length ? generation.excluded.map(e=><div key={e.id}><strong>{name(e.id)}</strong><small>{e.reason}</small></div>) : <span className="quiet">No excluded players.</span>}</div>}
      <div className="table-tools"><div className="search-field"><Search size={16}/><input value={search} onChange={e=>{setSearch(e.target.value);setShowRows(15)}} placeholder="Filter arrangements by player name or ID"/></div><label className="table-toggle"><input type="checkbox" checked={showFactorColumns} onChange={e=>setShowFactorColumns(e.target.checked)}/> Show six weighted contributions</label><span className="quiet small">Click a row to inspect; select a different arrangement from its score panel.</span></div>
      <div className="table-scroll">
        <table className="data-table compare-table">
          <thead>
            <tr>
              <th>Rank</th>
              <th>Team A</th>
              <th>Team B</th>
              <th>Mean game Δ</th>
              <th>Mean skill Δ</th>
              <th>Team Δ</th>
              <th>History T/O</th>
              {showFactorColumns && (
                <>
                  <th>Game pts</th>
                  <th>WS pts</th>
                  <th>Skill pts</th>
                  <th>Balance pts</th>
                  <th>Teammate pts</th>
                  <th>Opponent pts</th>
                </>
              )}
              <th>Score</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {comparison.slice(0, showRows).map(candidate => {
              const isWinner = candidate.id === generation.selectedId
              const isInspected = candidate.id === liveCandidate?.id
              return (
                <tr
                  key={candidate.id}
                  onClick={() => setInspectId(candidate.id)}
                  className={`${isWinner ? 'row-winning' : ''} ${isInspected ? 'row-inspected' : ''}`}
                >
                  <td>
                    {generation.candidates.indexOf(candidate) + 1}
                    {isWinner && <span className="winner-indicator"> ★</span>}
                  </td>
                  <td>{candidate.match.teamA.map(name).join(' + ')}</td>
                  <td>{candidate.match.teamB.map(name).join(' + ')}</td>
                  <td>{candidate.averageGameDifference.toFixed(2)}</td>
                  <td>{candidate.avgPairwise.toFixed(2)}</td>
                  <td>{candidate.teamDifference}</td>
                  <td>{candidate.teamCount} / {candidate.opponentCount}</td>
                  {showFactorColumns && OBJECTIVES.map(objective => (
                    <td key={objective} className="factor-td">
                      {candidate.components[objective].points.toFixed(2)}
                    </td>
                  ))}
                  <td><strong>{candidate.score.toFixed(2)}</strong></td>
                  <td><ChevronRight size={16}/></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="pagination"><span>Showing {Math.min(showRows,comparison.length)} of {comparison.length} valid arrangements</span>{comparison.length>showRows&&<button className="button button-outline" onClick={()=>setShowRows(v=>v+20)}>Show 20 more <ChevronDown size={15}/></button>}</div>
    </section>}

    <section className="panel history-panel">
      <div className="panel-topline">
        <h2>Late arrivals</h2>
        <button className="button button-outline" onClick={() => exportArrivals(session)}>
          <Download size={16}/> Export arrivals CSV
        </button>
      </div>
      {lateArrivals.length ? (
        <ul>
          {lateArrivals.map(record => (
            <li key={`${record.playerId}-${record.arrivedAt}`}>
              {name(record.playerId)} joined at {minClock(record.arrivedAt)}.
              {' '}Minimum TotalGames: {record.minimumTotalGames}. Additional MissedGames: {record.additionalMissedGames}.
              {' '}Total MissedGames: {record.missedGames}. New TotalGames: {record.totalGames}.
              {' '}{record.priorityActivatedAt !== null ? 'Late Priority activated.' : 'Joined the regular queue.'}
              {record.firstMatch && (
                <>
                  {' '}First match: Court {record.firstMatch.courtId}, generation {record.firstMatch.generationNumber},
                  {' '}started at {minClock(record.firstMatch.startedAt)}.
                  {record.priorityRemovedAt !== null && ' Late Priority cleared at dispatch. MissedGames retained.'}
                </>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="quiet">No late arrivals yet.</p>}
    </section>

    <section className="panel history-panel">
      <div className="panel-topline"><div><div className="eyebrow">SIMULATION TIMELINE</div><h2>Completed matches</h2></div><div className="row-actions"><button className="button button-outline" disabled={!session.history.length} onClick={()=>exportHistoryCSV(session)}><Download size={16}/> Export CSV</button><button className="icon-button" onClick={()=>setShowHistory(v=>!v)} title={showHistory?'Collapse history':'Expand history'}>{showHistory?<ChevronDown size={18}/>:<ChevronRight size={18}/>}</button></div></div>
      {showHistory && (session.history.length ? (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr><th>Game</th><th>Court</th><th>Start</th><th>Finish</th><th>Team A</th><th>Team B</th><th>Duration</th><th>Score</th><th>Formula</th></tr>
            </thead>
            <tbody>
              {[...session.history].reverse().map(match => (
                <tr key={match.index}>
                  <td>#{match.index}</td>
                  <td>Court {match.courtId}</td>
                  <td>{minClock(match.startedAt)}</td>
                  <td>{minClock(match.endedAt)}</td>
                  <td>{match.match.teamA.map(name).join(' + ')}</td>
                  <td>{match.match.teamB.map(name).join(' + ')}</td>
                  <td>{match.duration} min</td>
                  <td><strong>{match.selectedScore.toFixed(2)}</strong></td>
                  <td>
                    <button className="button button-outline compact" onClick={() => inspect(match.courtId, match.index)}>
                      Inspect game {match.index}
                    </button>
                    <details>
                      <summary>Configuration</summary>
                      <pre>{JSON.stringify(match.config, null, 2)}</pre>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="history-empty"><Info size={17}/> No matches completed yet.</div>
      ))}
    </section>
    <p className="page-footnote"><AlertCircle size={15}/> Experimental values and example weights are for calibration, not validated findings. Generate and re-evaluate never advance simulated time; only Advance to Next Finish does.</p>
  </div>
}
