import { loadTowerCatalogue } from "../../src/tower/catalogue";
import {
    createDefaultState,
    createSimulationInput,
    stepSimulation,
    withState,
} from "../../src/tower/simulation";
import type { CranePose, CraneSimulationState } from "../../src/tower/simulationTypes";

export interface T5HandCaseRow {
    readonly step: number;
    readonly timeS: number;
    readonly slewRad: number;
    readonly trolleyRadiusM: number;
    readonly hookHeightM: number;
    readonly slewVelocityRadPerS: number;
    readonly trolleyVelocityMPerS: number;
    readonly hoistVelocityMPerS: number;
}

export const T5_HAND_CASE_TABLE_HEADER =
    "| Step | Time (s) | Slew (rad) | Trolley (m) | Hoist (m) | Slew Vel | Trolley Vel | Hoist Vel |";
export const T5_HAND_CASE_TABLE_SEPARATOR =
    "|------|----------|------------|-------------|-----------|----------|-------------|-----------|";

/** Runs the documented MCT 88, 30 m jib hand case through the public API. */
export function generateT5HandCaseRows(): T5HandCaseRow[] {
    const catalogueResult = loadTowerCatalogue();
    if (!catalogueResult.ok) {
        throw new Error(`Catalogue validation failed: ${JSON.stringify(catalogueResult.errors)}`);
    }

    const crane = catalogueResult.catalogue.cranes.find((entry) => entry.id === "potain-mct-88");
    if (!crane) throw new Error("Crane potain-mct-88 not found");

    const defaultState = createDefaultState(0);
    let state: CraneSimulationState = withState(
        defaultState,
        { ...defaultState.pose, trolleyRadiusM: 2.7 },
        defaultState.slewVelocityRadPerS,
        defaultState.trolleyVelocityMPerS,
        defaultState.hoistVelocityMPerS,
    );
    const target: CranePose = {
        slewRad: Math.PI / 2,
        trolleyRadiusM: 20,
        hookHeightM: 30,
        timestampS: 0,
    };
    const inputResult = createSimulationInput(crane, state, target, 1, 30);
    if ("status" in inputResult) {
        throw new Error(`Failed to create hand-case input: ${inputResult.message}`);
    }

    const toRow = (step: number, current: CraneSimulationState): T5HandCaseRow => ({
        step,
        timeS: current.pose.timestampS,
        slewRad: current.pose.slewRad,
        trolleyRadiusM: current.pose.trolleyRadiusM,
        hookHeightM: current.pose.hookHeightM,
        slewVelocityRadPerS: current.slewVelocityRadPerS,
        trolleyVelocityMPerS: current.trolleyVelocityMPerS,
        hoistVelocityMPerS: current.hoistVelocityMPerS,
    });

    const rows = [toRow(0, state)];
    for (let step = 1; step <= 10; step++) {
        const result = stepSimulation({ ...inputResult, current: state });
        if (result.status !== "OK") {
            throw new Error(`Hand-case step ${step} failed: ${result.message}`);
        }
        state = result.state;
        rows.push(toRow(step, state));
    }
    return rows;
}

/** Formats API-produced rows using the precision and columns in Section 5. */
export function formatT5HandCaseTable(rows: readonly T5HandCaseRow[]): string {
    const lines = [T5_HAND_CASE_TABLE_HEADER, T5_HAND_CASE_TABLE_SEPARATOR];
    for (const row of rows) {
        lines.push(
            `| ${row.step} | ${row.timeS.toFixed(1)} | ${row.slewRad.toFixed(4)} | ` +
            `${row.trolleyRadiusM.toFixed(3)} | ${row.hookHeightM.toFixed(3)} | ` +
            `${row.slewVelocityRadPerS.toFixed(4)} | ${row.trolleyVelocityMPerS.toFixed(3)} | ` +
            `${row.hoistVelocityMPerS.toFixed(3)} |`,
        );
    }
    return lines.join("\n");
}
