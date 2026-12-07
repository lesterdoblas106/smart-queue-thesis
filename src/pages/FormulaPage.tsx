import { useEffect, useState } from 'react'
import { Activity, AlertCircle, Copy, Database, Download, FlaskConical, Info, RotateCcw, Settings2, SlidersHorizontal } from 'lucide-react'
import type { Config, CourtId, Dataset, ObjectiveId, PlayerSeed } from '../domain/types'
import { COURT_IDS, OBJECTIVES, OBJECTIVE_LABELS, RELAXATION_LAYER_COUNT } from '../domain/types'
import { configValid, weightsTotal } from '../domain/engine'
import { defaultConfig } from '../data/datasets'
import { saveFile } from '../utils/export'


    <section className="panel dataset-panel">
      <div className="panel-topline"><h2>Late-Arrival Priority and Compensation</h2></div>
      <p><strong>TotalGames = GamesPlayed + MissedGames.</strong> GamesPlayed counts completed matches.</p>
      <p>
        At arrival, add max(0, minimum TotalGames of present players − the arriving player’s TotalGames)
        to MissedGames. The minimum includes both courts and pending rosters. Arrivals at the same time
        share the same baseline. With no present players, add zero.
      </p>
      <p>
        A positive adjustment activates Late Priority. Base selection orders players by Late Priority,
        TotalGames ascending, Waiting Score descending, then arrival order. A priority player who
        cannot form a roster keeps priority while the search tries the next base.
      </p>
      <p>Priority clears at the player’s first match start. Canceling a pending match preserves it. MissedGames stays recorded for the session.</p>
    </section>
interface Props {
  config: Config
  onConfig: (config: Config) => void
  dataset: Dataset
  onDataset: (dataset: Dataset) => void
  durationIndices: Record<CourtId, number>
  onResetSession: () => void
  onQueue: () => void
}
const descriptions: Record<ObjectiveId,string> = {
  game: 'Compare effective match counts across all six player pairs',
  waiting: 'Give longer-sitting players priority',
  skill: 'Compare all six individual skill pairs', balance: 'Minimize the gap between team skill totals',
  teammate: 'Discourage repeat teammates', opponent: 'Discourage repeat opponents',
}
const formula: Record<ObjectiveId,string> = {
  game: '1 / (1 + α × mean pairwise game difference)',
  waiting: 'mean(roster WS) / max(eligible WS)',
  skill: '1 − Σ(six pairwise skill gaps) / 24', balance: '1 − |Σ Team A − Σ Team B| / 12',
  teammate: '1 / (1 + λₜ × avg. teammate repeats)', opponent: '1 / (1 + λₒ × avg. opponent repeats)',
}
const num = (v: string, fallback = 0) => v.trim() === '' ? fallback : Number.isFinite(Number(v)) ? Number(v) : fallback

const durationInputs = (durations: Dataset['durations']) => ({
  1: durations[1].join(', '),
  2: durations[2].join(', '),
})

export function FormulaPage({ config, onConfig, dataset, onDataset, durationIndices, onResetSession, onQueue }: Props) {
  const [durationText, setDurationText] = useState(() => durationInputs(dataset.durations))
  const [showDataEditor, setShowDataEditor] = useState(false)
  const [copied, setCopied] = useState(false)
  useEffect(() => setDurationText(durationInputs(dataset.durations)), [dataset.id])
  const total = weightsTotal(config)
  const valid = configValid(config)
  const gameParameter = config.gameFormula === 'inverse' ? 'gameSensitivity' : 'gameScale'
  const modify = <K extends keyof Config>(key: K, value: Config[K]) => onConfig({ ...config, [key]: value })
  const modifyWeight = (key: ObjectiveId, value: number) => modify('weights', { ...config.weights, [key]: Math.max(0, Math.min(100, value)) })
  const normalise = () => {
    if (total === 0) return
    const scaled = OBJECTIVES.map(o => config.weights[o] * 100 / total)
    const values = scaled.map(x => Math.floor(x))
    const remaining = 100 - values.reduce((a,b)=>a+b,0)
    const indices = scaled.map((x,i)=>({i,remainder:x-values[i]})).sort((a,b)=>b.remainder-a.remainder)
    for (let j=0;j<remaining;j++) values[indices[j].i]++
    modify('weights', Object.fromEntries(OBJECTIVES.map((o,i)=>[o,values[i]])) as Config['weights'])
  }
  const updatePlayer = (id: string, property: keyof PlayerSeed, value: number) => onDataset({ ...dataset,
    players: dataset.players.map(p => p.id===id ? { ...p, [property]: value } : p) })
  const saveDurations = (courtId: CourtId) => {
    const parsed = durationText[courtId].split(/[\s,;]+/).filter(Boolean).map(Number)
    if (parsed.length && parsed.every(n => Number.isFinite(n) && n > 0)) {
      onDataset({ ...dataset, durations: { ...dataset.durations, [courtId]: parsed } })
      setDurationText(current => ({ ...current, [courtId]: parsed.join(', ') }))
    } else alert('Enter positive numbers separated by commas. Example: 15, 18, 12, 21')
  }
  const exportConfig = () => saveFile('smart-queue-formula-configuration.json',JSON.stringify({ config, dataset },null,2),'application/json')
  const copyConfig = async () => {
    try { await navigator.clipboard.writeText(JSON.stringify(config,null,2)); setCopied(true); setTimeout(()=>setCopied(false),1500) }
    catch { exportConfig() }
  }
  return <div className="page-body">
    <div className="page-heading"><div><div className="eyebrow">ALGORITHM CALIBRATION · SIX OBJECTIVES</div><h1>Formula & Variables</h1><p>Adjust the objective weights, switch normalization rules, tune eligibility layers, and edit the synthetic datasets.</p></div><button className="button button-primary" onClick={onQueue}>Back to simulation <Activity size={17}/></button></div>
    <section className="panel formula-intro">
      <div className="formula-banner"><div><span className="eyebrow">NORMALIZED WEIGHTED SUM MODEL</span><h2>Match score = 100 × Σ(weight × normalized objective)</h2><p>All normalized objective scores are in [0, 1]. Higher scores are better. The selected doubles arrangement maximizes the configured score subject to eligibility.</p></div><div className={`weight-sum ${valid?'weight-good':'weight-bad'}`}><span>Weights allocated</span><strong>{total.toFixed(0)}%</strong><small>{valid?'Ready to generate':'Must total 100%'}</small></div></div>
      <div className="formula-action-row"><button className="button button-outline" onClick={normalise}><SlidersHorizontal size={16}/> Normalize to 100%</button><button className="button button-outline" onClick={copyConfig}><Copy size={16}/>{copied?'Copied!':'Copy configuration'}</button><button className="button button-outline" onClick={exportConfig}><Download size={16}/> Export JSON</button><button className="button button-outline" onClick={()=>onConfig(structuredClone(defaultConfig))}><RotateCcw size={16}/> Restore example defaults</button></div>
    </section>
    <div className="formula-grid">
      <section className="panel weight-editor"><div className="panel-topline"><div><div className="eyebrow">PRIMARY CALIBRATION</div><h2>Objective weights</h2><p>Adjust how strongly each factor affects the final match score.</p></div><span className={`chip ${valid?'chip-positive':'chip-warning'}`}>{total.toFixed(0)}% / 100%</span></div>
        {OBJECTIVES.map((o,i)=><div className="weight-row" key={o}><div className="weight-row-head"><div><span className="factor-index">0{i+1}</span><strong>{OBJECTIVE_LABELS[o]}</strong><small>{descriptions[o]}</small></div><div className="weight-input"><input aria-label={`${OBJECTIVE_LABELS[o]} weight percentage`} type="number" min="0" max="100" step="1" value={config.weights[o]} onChange={e=>modifyWeight(o,num(e.target.value))}/><span>%</span></div></div><input aria-label={`${OBJECTIVE_LABELS[o]} slider`} className="slider" type="range" min="0" max="100" step="1" value={config.weights[o]} onChange={e=>modifyWeight(o,Number(e.target.value))}/><div className="formula-inline"><code>{formula[o]}</code></div></div>)}
        {!valid&&<p className="notice notice-warning"><AlertCircle size={17}/> Invalid weight total or parameters. Generate will be unavailable until corrected.</p>}
      </section>
      <div className="formula-side">
        <section className="panel"><div className="panel-topline"><div><div className="eyebrow">PLAYER PRIORITY MODEL</div><h2>Waiting Score</h2></div><span className="chip chip-muted">Bench time only</span></div>
          <p className="quiet">WS = a × current bench wait + (1 − a) × average completed bench wait.</p>
          <div className="form-row"><label>Current bench-wait weight <strong>{Math.round(config.waitCurrentWeight*100)}%</strong></label><input className="slider" type="range" min="0" max="1" step="0.05" value={config.waitCurrentWeight} onChange={e=>modify('waitCurrentWeight',Number(e.target.value))}/></div>
          <div className="split-stat"><div><span>Current bench interval</span><strong>{Math.round(config.waitCurrentWeight*100)}%</strong></div><div><span>Average completed intervals</span><strong>{Math.round((1-config.waitCurrentWeight)*100)}%</strong></div></div>
          <p className="hint"><Info size={15}/> Current wait starts on arrival or after a game ends. It stops when the player is sent to court and is added to their completed waiting intervals.</p>
          <div className="field"><label>Roster waiting aggregation</label><select value={config.waitFormula} onChange={e=>modify('waitFormula',e.target.value as Config['waitFormula'])}><option value="mean">Mean of the four Waiting Scores (default)</option><option value="minimum">Minimum player Waiting Score</option></select></div>
        </section>
        <section className="panel"><div className="panel-topline"><div><div className="eyebrow">DECISION POLICY</div><h2>Scoring mode</h2></div></div>
          <div className="radio-card-group"><label className={`radio-card ${config.scoringMode==='weighted'?'active':''}`}><input type="radio" checked={config.scoringMode==='weighted'} onChange={()=>modify('scoringMode','weighted')}/><div><strong>Pure six-objective model</strong><span>Highest composite score wins (thesis default).</span></div></label><label className={`radio-card ${config.scoringMode==='fairness-first'?'active':''}`}><input type="radio" checked={config.scoringMode==='fairness-first'} onChange={()=>modify('scoringMode','fairness-first')}/><div><strong>Racket Arena fairness-first</strong><span>Ranks by smallest mean pairwise game difference, then composite score.</span></div></label></div>
          <div className="field"><label>Candidate search cap</label><input type="number" min="0" max="100" step="1" value={config.candidateLimit} onChange={e=>modify('candidateLimit',Math.max(0,Math.floor(num(e.target.value))))}/><small>0 = evaluate every eligible candidate. A positive cap picks the top priority candidates after filtering (minimum 3).</small></div>
        </section>
      </div>
    </div>

    <section className="panel"><div className="panel-topline"><div><div className="eyebrow">OBJECTIVE TRANSFORMATIONS</div><h2>Adjust individual mathematical calculations</h2><p>Change the shape of each objective without changing its overall meaning. All alternatives remain normalized to [0, 1].</p></div><Settings2 size={21} className="muted-icon"/></div>
      <div className="method-grid">
        <div className="method-card">
          <h3>01 · Game difference</h3>
          <label htmlFor="game-normalization">Normalization</label>
          <select
            id="game-normalization"
            value={config.gameFormula}
            onChange={event => modify('gameFormula', event.target.value as Config['gameFormula'])}
          >
            <option value="inverse">Inverse · 1 / (1 + α × mean difference)</option>
            <option value="linear">Linear · 1 − mean difference / scale</option>
          </select>
          <label htmlFor="game-normalization-parameter">
            {gameParameter === 'gameSensitivity' ? 'Sensitivity α' : 'Linear scale'}
          </label>
          <input
            id="game-normalization-parameter"
            type="number"
            step="0.1"
            min="0.1"
            value={config[gameParameter]}
            onChange={event => modify(gameParameter, Math.max(0.1, num(event.target.value, 0.1)))}
          />
          <small>Mean of the six absolute differences in effective games played.</small>
        </div>
        <div className="method-card"><h3>02 · Pairwise skill gap</h3><label>Normalization</label><select value={config.skillFormula} onChange={e=>modify('skillFormula',e.target.value as Config['skillFormula'])}><option value="linear">Linear · 1 − six-pair total/24</option><option value="inverse">Inverse · 1/(1 + α × pairwise mean)</option></select>{config.skillFormula==='inverse'&&<><label>Inverse sensitivity α</label><input type="number" min="0.1" step="0.1" value={config.skillSensitivity} onChange={e=>modify('skillSensitivity',Math.max(0.1,num(e.target.value,0.1)))}/></>}<small>Eligibility still compares each candidate's skill against the base player's skill.</small></div>
        <div className="method-card"><h3>03 · Team balance</h3><label>Normalization</label><select value={config.balanceFormula} onChange={e=>modify('balanceFormula',e.target.value as Config['balanceFormula'])}><option value="linear">Linear · 1 − team-total gap/12</option><option value="inverse">Inverse · 1/(1 + α × team-total gap)</option></select>{config.balanceFormula==='inverse'&&<><label>Inverse sensitivity α</label><input type="number" min="0.1" step="0.1" value={config.balanceSensitivity} onChange={e=>modify('balanceSensitivity',Math.max(0.1,num(e.target.value,0.1)))}/></>}<small>Difference between the sum of the opposing teams' two skill levels.</small></div>
        <div className="method-card"><h3>04 · Pairing diversity (both)</h3><label>Normalization</label><select value={config.diversityFormula} onChange={e=>modify('diversityFormula',e.target.value as Config['diversityFormula'])}><option value="inverse">Inverse · 1/(1 + λ × historical average)</option><option value="linear">Linear · 1 − λ × average / scale</option></select><div className="fields-2"><div><label>Teammate λ</label><input type="number" min="0" max="20" step="0.25" value={config.teammateSensitivity} onChange={e=>modify('teammateSensitivity',Math.max(0,num(e.target.value)))}/></div><div><label>Opponent λ</label><input type="number" min="0" max="20" step="0.25" value={config.opponentSensitivity} onChange={e=>modify('opponentSensitivity',Math.max(0,num(e.target.value)))}/></div></div>{config.diversityFormula==='linear'&&<><label>Linear scale</label><input type="number" min="0.1" step="0.25" value={config.diversityScale} onChange={e=>modify('diversityScale',Math.max(0.1,num(e.target.value,0.1)))}/></>}<small>Two teammate relationships and four opponent relationships per game. Zero repeats = 1.00.</small></div>
      </div>
    </section>

    <section className="panel">
      <div className="panel-topline">
        <div>
          <div className="eyebrow">HARD ELIGIBILITY BOUNDARIES</div>
          <h2>Six candidate relaxation layers</h2>
          <p>Players qualify against the base player and stay in the pool once admitted. The search stops when the pool reaches three partners.</p>
        </div>
        <span className="chip chip-positive">{RELAXATION_LAYER_COUNT} layers</span>
      </div>
      <div className="layer-editor">
        <div className="layer-header">
          <span>Layer</span><span>Max |effective games − base games|</span><span>Max |skill − base skill|</span>
        </div>
        {config.layers.map((layer, index) => (
          <div className="layer-edit-row" key={index}>
            <strong>Layer {index + 1}</strong>
            {(['gameGap', 'skillGap'] as const).map(gap => (
              <input
                key={gap}
                aria-label={`Layer ${index + 1} ${gap === 'gameGap' ? 'game' : 'skill'} gap`}
                type="number"
                min="0"
                max={gap === 'gameGap' ? 20 : 6}
                step="1"
                value={layer[gap]}
                onChange={event => {
                  const value = Math.max(0, Math.floor(num(event.target.value)))
                  modify('layers', config.layers.map((item, i) => i === index ? { ...item, [gap]: value } : item))
                }}
              />
            ))}
          </div>
        ))}
      </div>
      <p className="hint"><AlertCircle size={15}/> Layer 3 can admit players with more games while retaining players admitted by Layer 2.</p>
    </section>

    <section className="panel dataset-panel"><div className="panel-topline"><div><div className="eyebrow">CONTROLLED SYNTHETIC INPUTS</div><h2>Dataset & simulated match durations</h2><p>{dataset.name}: {dataset.description}</p></div><Database size={22} className="muted-icon"/></div>
      <div className="dataset-fields">
        {COURT_IDS.map(courtId => {
          const count = dataset.durations[courtId].length
          const index = durationIndices[courtId] % count
          return (
            <div className="field" key={courtId}>
              <label htmlFor={`court-duration-${courtId}`}>Court {courtId} duration sequence (minutes)</label>
              <div className="input-with-action">
                <input
                  id={`court-duration-${courtId}`}
                  value={durationText[courtId]}
                  onChange={event => setDurationText({ ...durationText, [courtId]: event.target.value })}
                />
                <button className="button button-soft" onClick={() => saveDurations(courtId)}>Apply</button>
              </div>
              <small>Duration index {index + 1} of {count}. Changes apply to future starts.</small>
            </div>
          )
        })}
      </div>
      <button className="disclosure" onClick={()=>setShowDataEditor(!showDataEditor)}>{showDataEditor?<RotateCcw size={16}/>:<Database size={16}/>} {showDataEditor?'Hide':'Edit'} player skill levels and arrival schedules</button>
      {showDataEditor&&<><div className="table-scroll"><table className="data-table"><thead><tr><th>Order</th><th>Player</th><th>Skill level</th><th>Arrival minute</th><th>Arrival after completed games</th></tr></thead><tbody>{dataset.players.map(p=><tr key={p.id}><td>#{p.order}</td><td><strong>{p.name}</strong> <span className="quiet small">({p.id})</span></td><td><select value={p.skill} onChange={e=>updatePlayer(p.id,'skill',Number(e.target.value))}>{Array.from({length:7},(_,i)=><option key={i+1} value={i+1}>S{i+1}</option>)}</select></td><td><input aria-label={`${p.name} arrival minute`} type="number" min="0" step="1" disabled={p.afterGames!==null} value={p.arrivalMinute} onChange={e=>updatePlayer(p.id,'arrivalMinute',Math.max(0,Math.floor(num(e.target.value))))}/></td><td><select value={p.afterGames===null?'minute':String(p.afterGames)} onChange={e=>onDataset({...dataset,players:dataset.players.map(x=>x.id===p.id?{...x,afterGames:e.target.value==='minute'?null:Number(e.target.value)}:x)})}><option value="minute">By minute (or initial)</option><option value="2">After match 2</option><option value="4">After match 4</option><option value="6">After match 6</option><option value="8">After match 8</option></select></td></tr>)}</tbody></table></div><div className="data-action-foot"><span><Info size={16}/> Player dataset edits take effect when the session is reset. Existing match histories won't be silently rewritten.</span><button className="button button-primary" onClick={onResetSession}><RotateCcw size={16}/> Reset using this dataset</button></div></>}
    </section>
    <div className="page-footnote"><FlaskConical size={16}/> For reproducible research, export each tested configuration and replay it from the same initial roster. Freeze the final parameters before your independent validation scenarios.</div>
  </div>
}
