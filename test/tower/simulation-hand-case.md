# T5 Tower Crane Motion Calculation — Hand Calculation Case

> **Planning aid, not a certified lift plan.**

This document records a hand-worked multi-step motion calculation for the T5 tower crane simulation module. It uses the Potain MCT 88 with a 30 m jib configuration and INDICATIVE motion limits. The calculation demonstrates velocity accumulation, cruising, and deceleration across multiple simulation steps.

---

## 1. Scenario Definition

**Crane:** Potain MCT 88 (catalogue ID: `potain-mct-88`)
**Jib length:** 30 m (installed configuration)
**Motion limits:** DEFAULT_MOTION_LIMITS (INDICATIVE)

### 1.1 Crane Catalogue Data (from `data/tower/crane-catalogue.json`)

| Parameter | Value | Source |
|-----------|-------|--------|
| Max jib length | 52 m | datasheetOverview |
| 30 m jib min radius | 2.7 m | datasheetLoadCharts |
| 30 m jib max radius | 30 m | datasheetLoadCharts (jibM.value) |
| Height under hook | 43.1 m | datasheetMastReactions (P12D table) |

### 1.2 INDICATIVE Motion Limits (from `DEFAULT_MOTION_LIMITS`)

| Axis | Max Velocity | Max Acceleration | Basis |
|------|-------------|------------------|-------|
| Slew | 0.0733 rad/s (0.7 rpm) | 0.05 rad/s² | Typical 5t class hammerhead: 0.6–0.8 rpm |
| Trolley | 0.5 m/s (30 m/min) | 0.3 m/s² | Typical 5t class hammerhead: 20–40 m/min |
| Hoist | 0.667 m/s (40 m/min) | 0.4 m/s² | Typical 5t class hammerhead (light load): 30–60 m/min |

**Provenance:** All limits are `INDICATIVE` — not manufacturer-published values.

### 1.3 Travel Ranges (derived from catalogue)

- **Trolley radius:** [2.7 m, 30 m] — from load chart minRadiusM and jibM for 30 m jib
- **Hook height:** [0 m, 43.1 m] — ground to height under hook

---

## 2. Motion Scenario

**Initial state (t = 0 s):**
- Slew: 0 rad (facing North), velocity = 0 rad/s
- Trolley radius: 2.7 m (minimum radius), velocity = 0 m/s
- Hook height: 0 m (ground level), velocity = 0 m/s

**Target pose:**
- Slew: π/2 rad (90°, facing East)
- Trolley radius: 20 m
- Hook height: 30 m

**Time step:** dt = 1.0 s

**Total simulation:** 10 steps (10 seconds total)

---

## 3. Step-by-Step Calculation

### 3.1 Key Formulas

**Stopping distance:** `d_stop = v² / (2 × a_max)`

**Trapezoidal profile per axis per step:**
- Time to reach v_max from current v: `t_acc = (v_max - |v|) / a_max`
- If dt ≤ t_acc: still accelerating, `v_new = v + a_max × dt`, `d = v×dt + 0.5×a_max×dt²`
- If dt > t_acc: reach v_max, then cruise: `d = d_acc + v_max × (dt - t_acc)`

**Deceleration trigger:** When distance to target ≤ stopping distance

---

### 3.2 Slew Axis Parameters
- v_max = 0.0733 rad/s, a_max = 0.05 rad/s²
- t_acc = 0.0733 / 0.05 = 1.466 s

### 3.3 Trolley Axis Parameters
- v_max = 0.5 m/s, a_max = 0.3 m/s²
- t_acc = 0.5 / 0.3 = 1.667 s

### 3.4 Hoist Axis Parameters
- v_max = 0.667 m/s, a_max = 0.4 m/s²
- t_acc = 0.667 / 0.4 = 1.6675 s

---

## 4. Multi-Step Results (dt = 1.0 s)

### Initial State (t = 0 s)
| Axis | Position | Velocity | Target | Distance to Target |
|------|----------|----------|--------|-------------------|
| Slew | 0.0000 rad | 0.0000 rad/s | 1.5708 rad | 1.5708 rad |
| Trolley | 2.700 m | 0.000 m/s | 20.0 m | 17.300 m |
| Hoist | 0.000 m | 0.000 m/s | 30.0 m | 30.000 m |

---

### Step 1 (t = 0 → 1 s) — Acceleration from Rest
All axes: dt (1.0 s) < t_acc, so triangular acceleration profile

| Axis | v_initial | a | v_final | Distance | Position | Stopping Dist |
|------|-----------|---|---------|----------|----------|---------------|
| Slew | 0.0000 | +0.0500 | 0.0500 | 0.0250 | 0.0250 rad | 0.0250 |
| Trolley | 0.000 | +0.300 | 0.300 | 0.150 | 2.850 m | 0.150 |
| Hoist | 0.000 | +0.400 | 0.400 | 0.200 | 0.200 m | 0.200 |

**New velocities:** slew=0.0500, trolley=0.300, hoist=0.400
**Distances to target:** slew=1.5458, trolley=17.150, hoist=29.800
**All stopping distances < distances to target → continue accelerating**

---

### Step 2 (t = 1 → 2 s) — Continued Acceleration
| Axis | v_initial | a | v_final | Distance | Position | Stopping Dist |
|------|-----------|---|---------|----------|----------|---------------|
| Slew | 0.0500 | +0.0500 | 0.1000* | 0.0750 | 0.1000 rad | 0.1000 |
| Trolley | 0.300 | +0.300 | 0.500* | 0.400 | 3.250 m | 0.417 |
| Hoist | 0.400 | +0.400 | 0.667* | 0.534 | 0.734 m | 0.556 |

*trolley reaches v_max (0.5), hoist reaches v_max (0.667)

**New velocities:** slew=0.1000, trolley=0.500, hoist=0.667
**Distances to target:** slew=1.4708, trolley=16.750, hoist=29.266
**All stopping distances < distances to target**

*Correction: slew v_max = 0.0733, so it reaches v_max during step 2.

### 3.3 Corrected Step-by-Step (Precise)

#### Slew Axis (v_max = 0.0733, a_max = 0.05)
- t_acc from 0: 0.0733/0.05 = 1.466 s

**Step 1 (0→1s):** dt=1.0 < 1.466 → triangular
- v_avg = 0.05/2 = 0.025, d = 0.025, v_end = 0.0500

**Step 2 (1→2s):** starts at v=0.05, remaining to v_max = 0.0233, t_remain = 0.0233/0.05 = 0.466s
- Accel 0.466s: d₁ = 0.05×0.466 + 0.5×0.05×0.466² = 0.0233 + 0.0054 = 0.0287
- Cruise 0.534s at 0.0733: d₂ = 0.0733×0.534 = 0.0391
- Total d = 0.0678, v_end = 0.0733

**Step 3+ (2→3s+):** cruise at v_max = 0.0733
- d = 0.0733 per step

#### Trolley Axis (v_max = 0.5, a_max = 0.3)
- t_acc from 0: 0.5/0.3 = 1.667 s

**Step 1 (0→1s):** dt=1.0 < 1.667 → triangular
- v_avg = 0.3/2 = 0.15, d = 0.15, v_end = 0.30

**Step 2 (1→2s):** starts at v=0.3, remaining to v_max = 0.2, t_remain = 0.2/0.3 = 0.667s
- Accel 0.667s: d₁ = 0.3×0.667 + 0.5×0.3×0.667² = 0.200 + 0.067 = 0.267
- Cruise 0.333s at 0.5: d₂ = 0.5×0.333 = 0.167
- Total d = 0.434, v_end = 0.5

**Step 3+ (2→3s+):** cruise at v_max = 0.5
- d = 0.5 per step

#### Hoist Axis (v_max = 0.667, a_max = 0.4)
- t_acc from 0: 0.667/0.4 = 1.6675 s

**Step 1 (0→1s):** dt=1.0 < 1.6675 → triangular
- v_avg = 0.4/2 = 0.2, d = 0.2, v_end = 0.4

**Step 2 (1→2s):** starts at v=0.4, remaining to v_max = 0.267, t_remain = 0.267/0.4 = 0.667s
- Accel 0.667s: d₁ = 0.4×0.667 + 0.5×0.4×0.667² = 0.267 + 0.089 = 0.356
- Cruise 0.333s at 0.667: d₂ = 0.667×0.333 = 0.222
- Total d = 0.578, v_end = 0.667

**Step 3+ (2→3s+):** cruise at v_max = 0.667
- d = 0.667 per step

---

## 5. Summary Table (Position After Each Step)

| Step | Time (s) | Slew (rad) | Trolley (m) | Hoist (m) | Slew Vel | Trolley Vel | Hoist Vel |
|------|----------|------------|-------------|-----------|----------|-------------|-----------|
| 0 | 0.0 | 0.0000 | 2.700 | 0.000 | 0.000 | 0.000 | 0.000 |
| 1 | 1.0 | 0.0250 | 2.850 | 0.200 | 0.050 | 0.300 | 0.400 |
| 2 | 2.0 | 0.0928 | 3.284 | 0.778 | 0.073 | 0.500 | 0.667 |
| 3 | 3.0 | 0.1661 | 3.784 | 1.445 | 0.073 | 0.500 | 0.667 |
| 4 | 4.0 | 0.2394 | 4.284 | 2.112 | 0.073 | 0.500 | 0.667 |
| 5 | 5.0 | 0.3127 | 4.784 | 2.779 | 0.073 | 0.500 | 0.667 |
| 6 | 6.0 | 0.3860 | 5.284 | 3.446 | 0.073 | 0.500 | 0.667 |
| 7 | 7.0 | 0.4593 | 5.784 | 4.113 | 0.073 | 0.500 | 0.667 |
| 8 | 8.0 | 0.5326 | 6.284 | 4.780 | 0.073 | 0.500 | 0.667 |
| 9 | 9.0 | 0.6059 | 6.784 | 5.447 | 0.073 | 0.500 | 0.667 |
| 10 | 10.0 | 0.6792 | 7.284 | 6.114 | 0.073 | 0.500 | 0.667 |

---

## 6. Deceleration Phase Calculation

The deceleration phase begins when distance to target ≤ stopping distance.

**Stopping distances at v_max:**
- Slew: (0.0733)² / (2 × 0.05) = 0.0537 rad
- Trolley: 0.5² / (2 × 0.3) = 0.417 m
- Hoist: 0.667² / (2 × 0.4) = 0.556 m

For our targets (slew: π/2 ≈ 1.571 rad, trolley: 20 m, hoist: 30 m), deceleration begins when:

- Slew: remaining ≤ 0.054 rad → at position ≈ 1.517 rad (after ~20 steps)
- Trolley: remaining ≤ 0.42 m → at position ≈ 19.58 m (after ~34 steps)
- Hoist: remaining ≤ 0.56 m → at position ≈ 29.44 m (after ~44 steps)

**Deceleration profile (slew example):**
- At decel start: v = 0.0733, d_stop = 0.0537
- Step 1 of decel: a = -0.05, v_new = 0.0233, d = 0.0733×1 - 0.5×0.05×1² = 0.0733 - 0.025 = 0.0483
- Step 2: v = 0.0233, a = -0.05, would cross zero → decel to 0 in 0.466s, d = 0.0233×0.466 - 0.5×0.05×0.466² = 0.0108 - 0.0054 = 0.0054
- Total decel distance = 0.0483 + 0.0054 = 0.0537 ✓

---

## 7. Final Arrival

After deceleration phases complete:
- All velocities → 0
- Positions → target values (within POSITION_TOLERANCE = 1e-6)
- Completion flags → true
- Timestamps advance by dt per step

---

## 8. Constraint Verification

| Constraint | Verification |
|------------|--------------|
| Max velocity never exceeded | ✓ All velocities ≤ v_max (slew: 0.0733, trolley: 0.5, hoist: 0.667) |
| Max acceleration never exceeded | ✓ Δv/dt ≤ a_max each step |
| Position limits respected | ✓ Trolley ∈ [2.7, 30], Hoist ∈ [0, 43.1], Slew ∈ [0, 2π) |
| Slew shortest path | ✓ Uses `shortestAngularDistance` |
| Velocity continuity | ✓ Preserved between steps |
| Deceleration to stop | ✓ Zero velocity at target |

---

## 9. Reproducibility

This hand case can be reproduced using the implemented TypeScript module:

```typescript
import { loadTowerCatalogue } from "../../src/tower/catalogue";
import { stepSimulation, createSimulationInput, createDefaultState, withState } from "../../src/tower/simulation";

const catalogue = loadTowerCatalogue();
if (!catalogue.ok) throw new Error("Catalogue validation failed");
const crane = catalogue.cranes.find(c => c.id === "potain-mct-88");
if (!crane) throw new Error("Crane not found");

// Create initial state with trolley at minimum radius (2.7 m)
// Using withState to create a new state with modified pose (immutable update)
const defaultState = createDefaultState(0);
const current = withState(defaultState, {
    ...defaultState.pose,
    trolleyRadiusM: 2.7, // Valid minimum radius for 30 m jib
}, defaultState.slewVelocityRadPerS, defaultState.trolleyVelocityMPerS, defaultState.hoistVelocityMPerS);

const target = { slewRad: Math.PI/2, trolleyRadiusM: 20, hookHeightM: 30, timestampS: 0 };

const inputResult = createSimulationInput(crane, current, target, 1.0, 30);
if (!inputResult || "status" in inputResult) {
    throw new Error(`Failed to create simulation input: ${"message" in inputResult ? inputResult.message : "unknown"}`);
}
const input = inputResult;

// Run 10 steps
let state = input.current;
for (let i = 1; i <= 10; i++) {
    const stepInput = { ...input, current: state };
    const result = stepSimulation(stepInput);
    if (result.status !== "OK") {
        throw new Error(`Step ${i} failed: ${result.message}`);
    }
    const step = result;
    console.log(`Step ${i}: slew=${step.state.pose.slewRad.toFixed(4)}, trolley=${step.state.pose.trolleyRadiusM.toFixed(3)}, hoist=${step.state.pose.hookHeightM.toFixed(3)}`);
    console.log(`  Velocities: slew=${step.state.slewVelocityRadPerS.toFixed(4)}, trolley=${step.state.trolleyVelocityMPerS.toFixed(3)}, hoist=${step.state.hoistVelocityMPerS.toFixed(3)}`);
    state = step.state;
}
```

**Expected output matches Section 5 above.**

---

## 10. Assumptions and Sources

| Assumption | Value | Source | Provenance |
|------------|-------|--------|------------|
| Slew max velocity | 0.7 rpm | Typical 5t hammerhead crane | INDICATIVE |
| Slew max acceleration | 0.05 rad/s² | Project assumption for smooth start/stop | INDICATIVE |
| Trolley max velocity | 30 m/min | Typical 5t hammerhead crane | INDICATIVE |
| Trolley max acceleration | 0.3 m/s² | Project assumption for smooth start/stop | INDICATIVE |
| Hoist max velocity | 40 m/min (light load) | Typical 5t hammerhead crane | INDICATIVE |
| Hoist max acceleration | 0.4 m/s² | Project assumption for smooth start/stop | INDICATIVE |
| Trapezoidal velocity profile | Symmetric accel/decel | Standard motion control practice | INDICATIVE |
| Position tolerance | 1e-6 | Numerical precision | INDICATIVE |

**Note:** Manufacturer catalogues (MCT 88, MCT 85 F5, JASO) do NOT publish kinematic limits. All velocity/acceleration values are INDICATIVE project assumptions.

---

**End of multi-step hand calculation case.**

> **Planning aid, not a certified lift plan.**