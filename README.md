# Smart Queue Thesis Lab

A **two-page Vite + React + TypeScript** calibration simulator with two concurrent doubles courts for the proposed Racket Arena six-objective Smart Queue algorithm. It does **not** read or modify your deployed Racket Arena app or use Firebase.

## Requirements

- Node.js **20.19+ or 22.12+** (Node 22 LTS recommended)
- npm
- A browser (Chrome, Edge, or Firefox)

## Run on your computer

1. Unzip `smart-queue-thesis-simulator.zip`.
2. Open a terminal in the extracted `smart-queue-thesis` directory.
3. Run:

   ```sh
   npm install
   npm run dev
   ```

4. Open the **Local** URL printed by Vite (typically `http://localhost:5173`).

To create a production build:

```sh
npm run build
npm run preview
```

To run algorithm unit tests:

```sh
npm test
npm run typecheck
```

This project uses only two screens: **Queue Simulator** and **Formula & Variables**.

## Quick walk-through

### Queue Simulator

1. The default dataset has **20 players**, with 17 present at the start. Two arrive after the second globally completed game and one arrives after the fourth.
2. Click **Generate Match** on Court 1 or Court 2. The simulator reserves the selected four players immediately. You can then generate on the other court from the remaining players.
3. Use **Inspect Court 1** or **Inspect Court 2** to review the base player, accepted layer, eligible pool, rankings, and six-objective score breakdown. A pending match can be switched to an alternative whose players are still available for that court.
4. Click **Send to Play** on each court to start its match at the current simulated minute. The match duration and projected finish are fixed at dispatch. The players' completed bench waits are recorded at start.
5. Click **Advance to Next Finish** to end the earliest scheduled match. If both finish together, both results are recorded before arrivals are processed. Only the courts that finished advance their duration indices.
6. Generate another match on a freed court while the other continues. Use **Trace JSON**, **Export comparison CSV**, and the completed-match CSV to capture the court assignments and formula snapshots. Use **Inspect game** in history to revisit that match's candidate comparison.

For example, if 12- and 18-minute matches start together at 00:00, the next finish is 00:12. If Court 1 starts a 10-minute match at 00:12, Court 2 still finishes next at 00:18 and Court 1 finishes at 00:22. Generating and dispatching keep the current clock time.

### Formula & Variables

- Adjust the six objective weights (total must be 100%). A **Normalize to 100%** helper is provided.
- Set the waiting-time ratio between the current bench interval and average completed intervals (70/30 by default).
- Choose between alternative normalization functions for mean pairwise game difference, pairwise skill, team balance, wait aggregation, and pairing diversity.
- Edit individual sensitivity constants (α/λ), all **seven** relaxation threshold rows, and the optional candidate search cap (0 = all).
- Use **Pure six-objective weighted score** for the thesis default. An **Racket Arena fairness-first** mode is also available to compare ranking policies; it prioritizes smaller mean pairwise game differences before the composite score.
- Edit the circular duration sequence for each court and see its current index. Court 1 uses the original sequence by default and Court 2 uses `[18, 13, 16, 20]`. Saved single-court sequences carry over to Court 1. Player roster edits apply on reset. Duration edits apply to future match starts.
- Switch between the default 20-player dataset and a **staggered-arrival sensitivity scenario**, both in `src/data/datasets.ts`.
- Export the complete formula configuration as JSON.

Changing formula parameters does **not** rewrite completed history. On returning to Queue, click **Re-evaluate roster** to calculate a new recommended match using exactly the same simulation time and history, before dispatching. If the formula changed, Send to Play is disabled until the pending evaluation is refreshed.

## Mathematical specification

All normalized objectives are in `[0, 1]`, and `Score = Σ (weight percentage × normalized objective)` is in `[0, 100]`.

| Objective | Default normalized score |
| --- | --- |
| Game Difference | Inverse `f_G = 1 / (1 + α × d)` (default `α = 1`). Linear `f_G = clamp(1 − d / scale, 0, 1)` (default `scale = 2`). Here `d = Σ(i < j) abs(Gᵢ − Gⱼ) / 6` is the mean of the six unique differences among the four players' effective game counts. |
| Waiting Priority | `f_W = mean(WS of four roster players) / max(WS of eligible players)`; when maximum is zero the score is zero |
| Pairwise Skill Gap | `f_S = 1 − (sum of six unique absolute skill differences) / 24` |
| Team Balance | `f_B = 1 − abs(sum(skill team A) − sum(skill team B)) / 12` |
| Teammate Diversity | `f_T = 1 / (1 + λ_T × (teammate pair history total / 2))` |
| Opponent Diversity | `f_O = 1 / (1 + λ_O × (opponent pair history total / 4))` |

Default coefficients `λ_T = 1`, `λ_O = 1`.

The numerator `24` is the maximum possible sum of the six unique pairwise differences under S1–S7 (a roster containing S1,S1,S7,S7). The numerator `12` is the maximum possible gap between the two teams' two-player skill totals.

Pair histories count **completed** games only. If no previous matches exist, both diversity scores are exactly **1.0** (10/10 points each under the default weights). The first game receives no repetition penalty.

### Bench-wait semantics

For player `p`:

`CurrentBenchWait_p = currentSimulatedMinute − benchSince_p`

`AverageBenchWait_p = sum(previous completed bench intervals) / count(intervals)`

`WS_p = 0.7 × CurrentBenchWait_p + 0.3 × AverageBenchWait_p` by default.

The historical average is zero when no previous interval exists. The current wait resets only when the player begins a match, and a new waiting interval begins when the game ends. A wait of zero minutes is a legitimate completed interval. Bench time follows the shared clock, including time spent reserved for a pending match. Players on either active court stop accruing bench time until their own match finishes. Late minute-based arrivals accumulate waiting time starting at their actual scheduled minute.

### Late-arrival compensation and priority

- `TotalGames = GamesPlayed + MissedGames`. Completed matches increment GamesPlayed only. Participation statistics use GamesPlayed.
- When a player joins, add `max(0, minimum present TotalGames − joining player's TotalGames)` to their existing MissedGames. The minimum covers waiting, reserved, and playing players on both courts. With no present players, the adjustment is zero.
- Players arriving together share a pre-arrival snapshot. Matches finishing at that timestamp update all affected players before arrivals are processed. Minute-triggered arrivals between finishes use the counts at their scheduled minute.
- A positive adjustment activates Late Priority. An unmatchable priority base retains priority and the inspector reports how many partners qualified before the search moves on.
- Generating, reserving, or canceling a pending match preserves priority. **Send to Play** clears it immediately for every priority player starting a match. Their MissedGames remain in the session.
- The Queue page, arrivals CSV, and JSON trace record compensation, priority timestamps, and the first match's court, generation, and start time.

For example, Marc joins with zero completed games and zero missed games when the lowest present TotalGames is three. He receives three MissedGames and Late Priority. He keeps priority while reserved and if the pending match is canceled. At his first dispatch, he returns to regular priority with three MissedGames and zero GamesPlayed. At the finish, he has one GamesPlayed, three MissedGames, and four TotalGames.

### Base-player selection and eligibility

- Sort available players by **Late Priority** first, then **TotalGames** ascending, raw Waiting Score descending, and arrival minute and dataset order.
- Use **TotalGames** (effective games) for the base-relative game threshold and the existing Game Difference scoring objective.
- The **base player** is first in this ordered queue, with fallback to the next eligible base when a priority player cannot form a roster. Players active on either court or reserved for the other court are excluded. Re-evaluating a pending match considers its own reserved players again.
- A candidate `c` passes layer `(ΔG, ΔS)` if `abs(effectiveGames(c) − effectiveGames(base)) ≤ ΔG` AND `abs(skill(c) − skill(base)) ≤ ΔS`.
- At each layer, add new qualifying partners to the cumulative pool and retain earlier admissions. Stop at the first layer where the pool has at least **three** partners. Return no match if fewer than three qualify after Layer 7. The candidate search window is unbounded by default; if set, only the first N qualifying players by priority are considered.
- Evaluate `choose(k, 3) × 3` arrangements with the fixed base player and candidate pool size `k`. Rank by composite score descending; ties are resolved by deterministic IDs. The fairness-first toggle instead ranks by mean pairwise game difference ascending and then composite score descending.

Default seven layers:

| Layer | Max games gap | Max skill gap |
| --- | ---: | ---: |
| 1 | 0 | 1 |
| 2 | 0 | 2 |
| 3 | 1 | 1 |
| 4 | 1 | 2 |
| 5 | 1 | 3 |
| 6 | 1 | 4 |
| 7 | 2 | 6 |

Layer 2 can admit equal-games partners with a skill difference of two. Those partners remain eligible in Layer 3, which admits players one game ahead and within one skill level. The inspector shows all seven thresholds, marks skipped layers, and records each evaluated layer's matches, new admissions, and cumulative count. Existing saved six-layer thresholds are replaced with the new defaults while other formula settings are retained.

**Important:** The candidate eligibility skill gap is relative to the base player. The roster-scoring pairwise gap considers **all six** relationships between the four final players. These are different calculations.

## Testing and reproducibility

The built-in test runner (`npm test`) covers:

- arrival compensation, priority activation and removal, canceled reservations, and fallback from unmatchable priority players;
- all seven relaxation thresholds and cumulative admission;
- 4 unique players and 3 arrangements per four-player group;
- skill sums 7/24 and 4/24 for the Lester/Moi/Lara example;
- zero-history diversity and repeated pairing penalties;
- overlapping matches, disjoint reservations and rosters, independent duration wraparound, earliest and simultaneous finishes, bench waits, and globally triggered late arrivals;
- config validation and changed-weight re-evaluation without advancing time;
- the **82.77 vs. 83.79** worked comparison using effective game counts `[2, 2, 2, 3]` in both rosters, giving a mean pairwise game difference of `0.5`.

Weights and edited datasets are stored in browser local storage. **Simulation history is kept in memory and resets on browser refresh**—download the JSON trace before leaving or refreshing if you need a permanent record. For controlled comparisons, reset to the same dataset and replay the same durations with each candidate formula configuration. Freeze formula parameters for independent validation and empirical evaluation, as described in your thesis methodology.

## Research scope and limitations

This app is a **calibration instrument**, not an implementation of FCFS, Random, or Strict Skill-Tier benchmarking and not a full Racket Arena replacement. The 20-player data are synthetic examples, not actual clinical or field findings. No game outcomes are simulated because the algorithm uses **completed game counts**, not wins, for prioritization. Exports contain generated candidate scores, parameter snapshots, and completed match traces to support later statistical analysis.

The original `Racket Arena.zip` was inspected only as a reference for the queue timing / game-count behaviors. The original repository, Firebase hosting, and live users are unaffected.

### Source code layout

```text
src/
  App.tsx                  # Two-page navigation and session state
  pages/QueuePage.tsx      # Two court panels, player queue, decisions, comparisons
  pages/FormulaPage.tsx    # Weights, mathematical functions, datasets, thresholds
  components/ScorePanel.tsx
  domain/types.ts          # Data contracts
  domain/engine.ts         # Pure matchmaking and simulation logic
  data/datasets.ts         # 20-player seeds and circular match durations
  utils/export.ts          # Candidate CSV and session JSON exports
scripts/test.cjs           # Offline test runner
```
#   s m a r t - q u e u e - t h e s i s  
 