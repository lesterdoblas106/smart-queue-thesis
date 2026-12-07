import { useState } from 'react'
import { Activity, ChartNoAxesCombined, FlaskConical, Code2, Settings2, ShieldCheck, SlidersHorizontal, Target } from 'lucide-react'
import { defaultConfig, DEFAULT_DATASETS } from './data/datasets'
import { cancelPending, chooseCandidate, createSession, endGame, generate, sendToPlay } from './domain/engine'
import { COURT_IDS, RELAXATION_LAYER_COUNT } from './domain/types'
import type { Config, Dataset, SessionState } from './domain/types'
import { FormulaPage } from './pages/FormulaPage'
import { QueuePage } from './pages/QueuePage'

const STORAGE_CONFIG = 'smart-queue-thesis-config-v1'
const STORAGE_DATASETS = 'smart-queue-thesis-datasets-v1'
const useSavedConfig = (): Config => {
  try {
    const raw = localStorage.getItem(STORAGE_CONFIG)
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Config>
      const defaults = structuredClone(defaultConfig)
      return {
        ...defaults,
        ...saved,
        layers: saved.layers?.length === RELAXATION_LAYER_COUNT ? saved.layers : defaults.layers,
      }
    }
  } catch { /* fall back */ }
  return structuredClone(defaultConfig)
}
const useSavedDatasets = (): Dataset[] => {
  try { const raw = localStorage.getItem(STORAGE_DATASETS); if (raw) {
    const saved = JSON.parse(raw) as (Omit<Dataset, 'durations'> & { durations: Dataset['durations'] | number[] })[]
    if (Array.isArray(saved) && saved.length > 0) {
      const migrated = saved.map(dataset => ({
        ...dataset,
        durations: Array.isArray(dataset.durations)
          ? { 1: dataset.durations, 2: [...DEFAULT_DATASETS[0].durations[2]] }
          : dataset.durations,
      }))
      if (migrated.every(dataset => dataset.players?.length && COURT_IDS.every(id => dataset.durations?.[id]?.length))) {
        return migrated
      }
    }
  }} catch { /* fall back */ }
  return structuredClone(DEFAULT_DATASETS)
}

export default function App() {
  const [config, setConfig] = useState<Config>(useSavedConfig)
  const [datasets, setDatasets] = useState<Dataset[]>(useSavedDatasets)
  const [datasetId, setDatasetId] = useState('thesis-20')
  const [session, setSession] = useState<SessionState>(()=>createSession(useSavedDatasets().find(d=>d.id==='thesis-20')??DEFAULT_DATASETS[0]))
  const [page, setPage] = useState<'queue'|'formula'>('queue')
  const dataset = datasets.find(d=>d.id===datasetId)??datasets[0]
  const changeConfig = (value: Config) => {
    setConfig(value)
    try { localStorage.setItem(STORAGE_CONFIG, JSON.stringify(value)) } catch { /* optional persistence */ }
  }
  const changeDataset = (value: Dataset) => {
    const next = datasets.map(d=>d.id===value.id?value:d)
    setDatasets(next)
    try { localStorage.setItem(STORAGE_DATASETS, JSON.stringify(next)) } catch { /* optional persistence */ }
  }
  const hasSessionProgress = session.history.length > 0 ||
    COURT_IDS.some(id => session.courts[id].active || session.courts[id].pending)
  const reset = (nextDataset = dataset) => {
    if (hasSessionProgress && !window.confirm('Reset the simulation clock, player statistics, candidate scores, and match history? Your configuration and edited datasets will be kept.')) return
    setSession(createSession(nextDataset))
  }
  const chooseDataset = (id: string) => {
    const choice = datasets.find(d=>d.id===id)
    if (!choice) return
    if (hasSessionProgress && !window.confirm('Switch dataset and start a new simulation? Current unsaved session history will be cleared.')) return
    setDatasetId(id)
    setSession(createSession(choice))
  }
  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Activity size={24}/></div><div><strong>SMART QUEUE</strong><span>THESIS LAB / v1.0</span></div></div>
      <div className="side-section-caption">WORKSPACE</div>
      <nav className="nav-list" aria-label="Pages"><button className={`nav-link ${page==='queue'?'active':''}`} onClick={()=>setPage('queue')}><Target size={19}/><span>Queue Simulator</span><span className="nav-end">01</span></button><button className={`nav-link ${page==='formula'?'active':''}`} onClick={()=>setPage('formula')}><SlidersHorizontal size={19}/><span>Formula & Variables</span><span className="nav-end">02</span></button></nav>
      <div className="sidebar-divider"/>
      <div className="side-section-caption">ACTIVE EXPERIMENT</div>
      <div className="sidebar-meta"><div><small>Algorithm</small><strong>Multi-objective WSM</strong></div><div><small>Relaxation</small><strong>{RELAXATION_LAYER_COUNT} progressive layers</strong></div><div><small>Court setup</small><strong>2 doubles courts</strong></div></div>
      <div className="sidebar-bottom"><div className="side-tip"><ShieldCheck size={20}/><div><strong>Independent sandbox</strong><span>Original Racket Arena files remain unchanged.</span></div></div><div className="side-signature"><FlaskConical size={14}/> Algorithm calibration · TypeScript</div></div>
    </aside>
    <main className="main-area"><header className="topbar"><div className="topbar-left"><span className="topbar-brand">SMART QUEUE <span>LAB</span></span><div className="topbar-divider"/><span className="topbar-subtitle">{page==='queue'?'Live simulation':'Parameter control'}</span></div><div className="topbar-right"><span className="header-label"><ChartNoAxesCombined size={15}/> Scenario</span><select aria-label="Select simulation dataset" className="scenario-select" value={datasetId} onChange={e=>chooseDataset(e.target.value)}>{datasets.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select><span className="header-chip"><span className="pulse-dot"/> Local-only</span></div></header>
      {page === 'queue' ? (
        <QueuePage
          session={session}
          config={config}
          dataset={dataset}
          onGenerate={courtId => setSession(current => generate(current, config, courtId))}
          onSend={courtId => setSession(current => sendToPlay(current, dataset, courtId))}
          onEnd={() => setSession(endGame)}
          onCancel={courtId => setSession(current => cancelPending(current, courtId))}
          onReset={() => reset()}
          onChoose={(courtId, id) => setSession(current => chooseCandidate(current, id, courtId))}
          onGoConfig={() => setPage('formula')}
        />
      ) : (
        <FormulaPage
          config={config}
          onConfig={changeConfig}
          dataset={dataset}
          onDataset={changeDataset}
          durationIndices={{ 1: session.courts[1].durationIndex, 2: session.courts[2].durationIndex }}
          onResetSession={() => reset()}
          onQueue={() => setPage('queue')}
        />
      )}
      <footer className="footer"><span>Racket Arena · Smart Queue Research Simulator</span><span><Settings2 size={14}/> Synthetic calibration environment · <Code2 size={14}/> Local source project</span></footer>
    </main>
  </div>
}
