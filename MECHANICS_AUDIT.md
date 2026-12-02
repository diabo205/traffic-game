# Game Mechanics Audit — Karachi Traffic 3D

**Date:** 2026-11-21  
**Scope:** Core simulation (`src/sim/`), vehicle roster & physics (`PlayerCar.ts`), Route Run (`World.ts`, `LevelManager.ts`, `road.ts`, `TrafficManager.ts`, `HazardManager.ts`), Free Roam / Saddar Taxi (`CityWorld.ts`, `Fares.ts`, `Stunts.ts`, `CityTraffic.ts`, `Pedestrians.ts`, `Props.ts`), unified input (`InputManager.ts`), and top-level progression/economy (`Game.ts`).

---

## 1. Executive Summary & Live Telemetry

The core simulation architecture is solid: pure deterministic 60 Hz TypeScript in `src/sim/` with seeded PRNG (`mulberry32`), OBB collision, unified Keyboard/Touch/Gamepad input, and **105/105 passing unit tests** (`npm test`, 18 suites).

However, running the multi-seed playtest harness (`node tools/playtest/balance.mjs --seeds 8 --check`, `vehicle=alto`) flags **two failing balance targets**:

| Mode | Metric | Actual | Target | Status |
| :--- | :--- | :---: | :---: | :---: |
| **Route Run** | Bot Win Rate | **38%** (3/8; 5 timeouts, 0 wrecks) | `>= 70%` | **FAIL** |
| **Route Run** | Avg HP on Win | **38.7 HP** | `>= 25` | PASS |
| **Free Roam** | Shifts with `>= 3` fares | **0%** (avg 0.63 fares, Rs 476) | `>= 80%` | **FAIL** |
| **Both** | NaN/Inf & Teleports | **0 / 0** | `0` | PASS |

### Route Run Zone Breakdown (8 seeds, `alto`)

- **Saddar (`0–1.1 km`)**: reached `100%` | avg crashes `4.38`
- **Lyari Expressway (`1.1–2.9 km`)**: reached `75%` | avg crashes `0.88`
- **Clifton (`2.9–4.2 km`)**: reached `75%` | avg crashes `7.25`
- **Outlier seeds**: `1001` (timeout at 12%, 76 HP, 4 crashes), `1686` (timeout at 15%, 85.9 HP, 2 crashes), `1823` (timeout at 74%, 80.2 HP, 10 crashes)

---

## 2. Critical Mechanical Bugs & Mismatches

1. **Traffic AI hardcodes Suzuki Alto dimensions for all player vehicles**
   - [src/sim/TrafficManager.ts#L210](src/sim/TrafficManager.ts#L210) and [src/sim/TrafficManager.ts#L439-L440](src/sim/TrafficManager.ts#L439-L440) hardcode `0.74` (half-width) and `1.7` (half-length) instead of `player.spec.halfWidth` / `player.spec.halfLength`.
   - [src/sim/city/CityTraffic.ts#L408](src/sim/city/CityTraffic.ts#L408) explicitly passes `ALTO.halfWidth, ALTO.halfLength`.
   - **Impact**: When driving the `suv` (`0.94 × 2.53` m half-extents) or `minibus` (`1.12 × 4.05` m half-extents), NPCs underestimate the player's footprint by up to **0.38 m laterally** and **2.35 m longitudinally**, causing avoidable rear-ends and lane-change collisions.

2. **Free starter `'65 Mustang` (`coupe`) strictly dominates the Suzuki Alto (and outpaces paid unlocks)**
   - [src/sim/PlayerCar.ts#L203-L209](src/sim/PlayerCar.ts#L203-L209) sets both `alto` and `coupe` to `VEHICLE_COST = 0`.
   - In [src/sim/PlayerCar.ts#L52-L112](src/sim/PlayerCar.ts#L52-L112), `coupe` beats `alto` on nearly every road metric: `driveAccel` (`5.55` vs `4.6`), `topSpeedMul` (`1.14` vs `1.0`), `brakeDecel` (`11.2` vs `10.5`), `maxLateralAccel` (`10.4` vs `9.8`), `damageRes` (`0.92` vs `1.0`), and nitrous (`11.8` accel / `1.15s` cooldown / `1.18×` duration vs `9.5` / `1.4s` / `1.0×`).
   - **Impact**: The `alto` has no mechanical niche on asphalt, and the free `coupe` also has higher top speed and stronger boost than the Rs 400 `rickshaw` and Rs 800 `suv`.

3. **Horn & Dipper behavior is inconsistent between Route Mode and City Mode**
   - In [src/sim/city/CityTraffic.ts#L244-L273](src/sim/city/CityTraffic.ts#L244-L273), *any* same-direction NPC yields to `horn` or `dipper` (except carts changing lanes).
   - In [src/sim/TrafficManager.ts#L273-L280](src/sim/TrafficManager.ts#L273-L280) and [src/sim/TrafficManager.ts#L344-L357](src/sim/TrafficManager.ts#L344-L357), only `bike` reacts to horn/dipper and only `car` reacts to dipper — `minibus`, `rickshaw`, `truck`, and `cart` completely ignore both.

4. **Dead / duplicate boost constants in `MOVES`**
   - [src/sim/PlayerCar.ts#L300-L302](src/sim/PlayerCar.ts#L300-L302) still defines `MOVES.boostAccel`, `MOVES.boostTopSpeed`, and `MOVES.boostCooldown`, even though `PlayerCar` now reads per-vehicle values from `this.spec`.

---

## 3. Mode-by-Mode Balance & Design Gaps

### Route Run ([src/sim/World.ts](src/sim/World.ts), [src/sim/LevelManager.ts](src/sim/LevelManager.ts), [src/sim/road.ts](src/sim/road.ts))
- **Clifton crash spike**: Bot telemetry shows **7.25 avg crashes in Clifton** (`2.9–4.2 km`) vs **0.88 on Lyari Expressway**, caused by stacking the densest traffic ([src/sim/road.ts#L67](src/sim/road.ts#L67), `trafficSpacing: 25`) with double-row VIP roadblocks ([src/sim/HazardManager.ts#L73](src/sim/HazardManager.ts#L73), `roadblockEvery: [380, 480]`).
- **No stunt/risk-reward layer**: `Stunts` is City-only. Drifting and near-misses in Route Mode grant no score, no Rupees, and no time bonus.
- **Binary payout**: [src/Game.ts#L1049](src/Game.ts#L1049) awards a flat `Rs 300` only on full completion (`FINISH_Z`); reaching 95% pays `Rs 0`.
- **Multi-NPC pinball damage**: Walls share `lastWallHitTick` (`36` ticks / `0.6s` cooldown), but each NPC tracks its own `n.lastHitTick` ([src/sim/World.ts#L370](src/sim/World.ts#L370)), allowing rapid stacked damage when squeezed between two vehicles.

### Free Roam / Saddar Taxi ([src/sim/city/CityWorld.ts](src/sim/city/CityWorld.ts), [src/sim/city/Fares.ts](src/sim/city/Fares.ts), [src/sim/city/Stunts.ts](src/sim/city/Stunts.ts))
- **Tight fare timers & steep shift ranks**: [src/sim/city/Fares.ts#L212-L214](src/sim/city/Fares.ts#L212-L214) budgets `dist / 9.0 + 8s` (`9.8 m/s + 6s` for VIP) plus `0.7s` boarding + `0.4s` alighting below `2.6 m/s` ([src/sim/city/Fares.ts#L67-L71](src/sim/city/Fares.ts#L67-L71)). In congested Saddar intersections, this contributes to the bot averaging `0.63` fares/shift (`0%` reaching `>= 3` fares), while `shiftRank` ([src/sim/city/Fares.ts#L149-L156](src/sim/city/Fares.ts#L149-L156): `S >= 2800`, `A >= 1900`, `B >= 1100`, `C >= 500`) sits far above typical baseline runs.
- **Hidden vehicle perk**: [src/sim/city/Fares.ts#L216](src/sim/city/Fares.ts#L216) gives the `minibus` `partyCount = 3` (vs `2` for other vehicles) on Party fares, increasing leg pay and stunt tip multipliers — good thematic flavor, but undisclosed in the UI, and no other vehicle has an equivalent mode perk.

### Controls & Arcade Moves ([src/sim/PlayerCar.ts](src/sim/PlayerCar.ts), [src/input/InputManager.ts](src/input/InputManager.ts))
- **Good anti-exploit guardrails**: Drift-boost prevents ±wiggle farming (`driftDir` reset in [src/sim/PlayerCar.ts#L658-L663](src/sim/PlayerCar.ts#L658-L663)), dash requires rolling speed (`v > 5.5` and `< 0.55 * vTop`, `4s` cooldown in [src/sim/PlayerCar.ts#L694](src/sim/PlayerCar.ts#L694)), and wall-riding is capped (`BARRIER_RIDE_CAP = 0.45` after `0.45s` in [src/sim/World.ts#L216-L221](src/sim/World.ts#L216-L221)).
- **Auto-gas breaks Dash on mobile**: With `autoGas` enabled ([src/input/InputManager.ts#L322](src/input/InputManager.ts#L322)), `throttle` stays pinned at `1` unless braking, making the double-tap gas **Dash** (`throttle < 0.2` then `> 0.8` within `0.28s`) nearly impossible to trigger without tapping brake.

### Economy & Progression ([src/Game.ts](src/Game.ts), [src/sim/PlayerCar.ts](src/sim/PlayerCar.ts))
- **Short progression ceiling**: All vehicles unlock by `Rs 1,200` cumulative earnings, with no post-unlock sinks (upgrades, liveries/paint, or customization — despite the `CUSTOMIZATION RATING` bar in the Car Select UI).
- **Tow fee vs persistent bank mismatch**: [src/Game.ts#L826-L829](src/Game.ts#L826-L829) only credits upward deltas of `f.money` to `this.bank`, so a tow ([src/sim/city/CityWorld.ts#L329-L334](src/sim/city/CityWorld.ts#L329-L334)) reduces shift money (`Rs 120..300`) without reducing `bank`, and re-earning that amount credits `bank` again.

---

## 4. Prioritized Recommendations

1. **Fix NPC player-hitbox bug first** — Replace hardcoded `0.74`/`1.7` and `ALTO` dimensions in `TrafficManager.ts` and `CityTraffic.ts` with `player.spec.halfWidth` / `player.spec.halfLength`.
2. **Re-tier vehicle economy & roles** — Either price `coupe` (e.g., Rs 600–1000) so `alto` is the true starter, or give `alto` a clear advantage (e.g., tighter city filtering/economy bonus) and surface per-vehicle perks in `VEHICLE_SHOWCASE`.
3. **Investigate the two failing bot balance targets** — Profile the worst Route seeds (`1001`, `1686` timing out at 12–15% in Saddar) and City fare pacing (`Fares.ts` pace/pad + `DROP_RADIUS`/`BOARD_TIME`) to distinguish bot AI weaknesses from overly punishing timers/traffic density.
4. **Unify horn/dipper & Route risk-reward** — Make Route traffic respect horn/dipper more consistently, and consider adding partial Route Rupee payouts (per checkpoint) plus near-miss/drift bonuses.
5. **Add a clean Dash trigger for `autoGas` users** and remove the unused boost constants from `MOVES`.
