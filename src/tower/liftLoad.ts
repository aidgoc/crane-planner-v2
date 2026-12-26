/**
 * What the assessed mass of a tower lift is made of. The mode names match
 * `mass_basis` in the S8 handoff contract.
 */
export type LiftLoad =
    | { readonly mode: "payload_only"; readonly payloadT: number }
    | {
          readonly mode: "total_suspended";
          readonly payloadT: number;
          readonly riggingT: number;
          readonly hookBlockT: number;
      };

export type LiftLoadMode = LiftLoad["mode"];

/**
 * The mass to compare with crane capacity. A payload-only mass is passed on
 * unchanged because the pick engine validates it. A total is validated part
 * by part, since a sum can hide a negative part. The sum is not rounded.
 */
export function assessedLoadT(load: LiftLoad): number {
    if (load.mode === "payload_only") return load.payloadT;
    if (!Number.isFinite(load.payloadT) || load.payloadT <= 0) throw new RangeError("Enter a payload above 0 t.");
    if (!Number.isFinite(load.riggingT) || load.riggingT < 0) throw new RangeError("Enter a rigging mass of 0 t or more.");
    if (!Number.isFinite(load.hookBlockT) || load.hookBlockT < 0) throw new RangeError("Enter a hook block mass of 0 t or more.");
    // Unrounded on purpose: rounding could hide a small excess and turn a FAIL into a PASS.
    return load.payloadT + load.riggingT + load.hookBlockT;
}

const tonnes = (value: number): string => `${Number(value.toFixed(3))} t`;

/** `totalT` lets a caller show the mass the capacity check actually used. */
export function describeLiftLoad(load: LiftLoad, totalT = assessedLoadT(load)): string {
    return load.mode === "payload_only"
        ? `Payload only: ${tonnes(load.payloadT)}. Rigging and hook block are not included, so this does not cover the total suspended load.`
        : `Total suspended load: payload ${tonnes(load.payloadT)} + rigging ${tonnes(load.riggingT)} + hook block ${tonnes(load.hookBlockT)} = ${tonnes(totalT)}.`;
}
