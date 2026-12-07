import { BarChart3, Crown, Info, UserRoundCheck, UsersRound } from 'lucide-react'
import type { Candidate, Generation, PlayerState } from '../domain/types'
import { OBJECTIVES, OBJECTIVE_LABELS } from '../domain/types'
import { round } from '../domain/engine'

const pct = (n: number) => `${(n * 100).toFixed(1)}%`

interface Props {
  candidate: Candidate
  players: Record<string, PlayerState>
  selected: boolean
  canSelect: boolean
  selectionConflict: boolean
  onSelect?: () => void
  rank?: number
  generation?: Generation | null
}
const nameOf = (players: Record<string, PlayerState>, id: string) => players[id]?.name ?? id

export function ScorePanel({ candidate, players, selected, canSelect, selectionConflict, onSelect, rank, generation }: Props) {
  const teamSum = (ids: string[]) => ids.reduce((total, id) => total + players[id].skill, 0)
  return <section className="panel score-panel">
    <div className="panel-topline">
      <div><div className="eyebrow">MATCH DECISION INSPECTOR</div><h2>Court {generation?.courtId} · Score breakdown</h2></div>
      <span className={`chip ${selected ? 'chip-positive' : 'chip-muted'}`}>{selected ? 'Selected arrangement' : `Candidate ${rank ?? '—'}`}</span>
    </div>
    <div className="score-hero">
      <div><div className="score-number">{candidate.score.toFixed(2)}<span>/100</span></div><p>Composite weighted score</p></div>
      <div className="score-highlight"><BarChart3 size={19} /><span>Six objectives<br/>fully calculated</span></div>
    </div>
    <div className="two-teams">
      <div className="team-tile"><div className="team-tag team-blue">TEAM A <span>∑ S{teamSum(candidate.match.teamA)}</span></div>{candidate.match.teamA.map(id => <div className="team-player" key={id}>{nameOf(players, id)} <span>S{players[id].skill}</span></div>)}</div>
      <div className="versus">VS</div>
      <div className="team-tile"><div className="team-tag team-orange">TEAM B <span>∑ S{teamSum(candidate.match.teamB)}</span></div>{candidate.match.teamB.map(id => <div className="team-player" key={id}>{nameOf(players, id)} <span>S{players[id].skill}</span></div>)}</div>
    </div>
    <div className="score-factors">
      {OBJECTIVES.map(o => <div className="score-factor" key={o}>
        <div className="score-factor-top"><span>{OBJECTIVE_LABELS[o]}</span><strong>{candidate.components[o].points.toFixed(2)} <span>/{candidate.components[o].weight}</span></strong></div>
        <div className="bar-track"><div className={`bar-fill ${o}`} style={{ width: pct(candidate.components[o].normalized) }}/></div>
        <div className="score-factor-bottom">
          <span>
            {o === 'game' ? 'Pairwise average' : 'Raw'}: {round(candidate.components[o].raw, 3)}
            {' · Normalized: '}{pct(candidate.components[o].normalized)}
          </span>
          <span>{candidate.components[o].weight}% weight</span>
        </div>
        <div className="component-detail">{candidate.components[o].detail}</div>
      </div>)}
    </div>
    {generation && <div className="explain-note"><Crown size={16}/>{selected ? 'Selected arrangement. The highest-ranked candidate follows the scoring mode shown in the comparison table.' : 'Alternative valid doubles arrangement from the same generation.'}<span>
        Base: {nameOf(players, generation.baseId)} · Layer {generation.usedLayer} · Generation {generation.number}
        {' · '}{selected && candidate.id !== generation.candidates[0].id ? 'Manual selection' : `Rank ${rank}`}
      </span></div>}
    <div className="subsection-title"><UsersRound size={16}/> Six effective-game differences</div>
    <div className="mini-data-grid">
      {candidate.gamePairwiseDetails.map(pair => (
        <div key={`${pair.a}-${pair.b}`}>
          <span>{nameOf(players, pair.a)} – {nameOf(players, pair.b)}</span>
          <strong>{pair.difference}</strong>
        </div>
      ))}
    </div>
    <div className="subsection-title"><UsersRound size={16}/> Six individual skill differences</div>
    <div className="mini-data-grid">
      {candidate.pairwiseDetails.map(p => <div key={`${p.a}-${p.b}`}><span>{nameOf(players, p.a)} – {nameOf(players, p.b)}</span><strong>{p.difference}</strong></div>)}
    </div>
    <p className="quiet small">Pairwise sum {candidate.pairwiseSum} ÷ 6 = {candidate.avgPairwise.toFixed(3)} average; skill score = 1 − {candidate.pairwiseSum}/24 when linear mode is active. Team balance is |∑A − ∑B| = {candidate.teamDifference}.</p>
    <div className="subsection-title"><UserRoundCheck size={16}/> Pairing histories used in scoring</div>
    <div className="pairing-columns">
      <div><div className="tiny-header">TEAMMATES · 2 PAIRS</div>{candidate.teammateDetails.map((p,i) => <div className="pair-row" key={i}><span>{nameOf(players,p.a)} + {nameOf(players,p.b)}</span><strong>{p.count}×</strong></div>)}<div className="tiny-total">Average: {round(candidate.teamCount/2,3)}</div></div>
      <div><div className="tiny-header">OPPONENTS · 4 PAIRS</div>{candidate.opponentDetails.map((p,i) => <div className="pair-row" key={i}><span>{nameOf(players,p.a)} vs {nameOf(players,p.b)}</span><strong>{p.count}×</strong></div>)}<div className="tiny-total">Average: {round(candidate.opponentCount/4,3)}</div></div>
    </div>
    {selectionConflict && <p className="hint">A player in this arrangement is assigned to the other court.</p>}
    {canSelect && !selected && <button className="button button-primary full" onClick={onSelect}><UserRoundCheck size={17}/> Use this arrangement for Court {generation?.courtId}</button>}
    <p className="quiet small note-line"><Info size={14}/> All pairing counts come from previously completed games only. Zero history earns the maximum normalized diversity score.</p>
  </section>
}
