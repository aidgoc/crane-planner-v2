import highRiseDxf from "../../data/sample-site/sample-site.dxf?raw";
import highRise from "../../data/sample-site/sample-site.json";
import lowRiseDxf from "../../data/low-rise-site/low-rise-site.dxf?raw";
import lowRise from "../../data/low-rise-site/low-rise-site.json";

export interface SampleSite {
    readonly name: string;
    readonly dxf: string;
    /** Example values for a synthetic site. Not recommendations. */
    readonly lift: {
        readonly mastX: number;
        readonly mastY: number;
        readonly loadT: number;
        readonly radiusM: number;
        readonly clearanceM: number;
        readonly heightClearanceM: number;
    };
    /** Example mobile boom pose (test inputs), or null when the site has none. Not a recommendation. */
    readonly mobileBoom: {
        readonly x: number;
        readonly y: number;
        readonly boomLengthM: number;
        readonly boomRadiusM: number;
        readonly elevationDeg: number;
        readonly slewDeg: number;
        readonly buildingClearanceM: number;
        readonly sweepStartDeg: number;
        readonly sweepEndDeg: number;
        readonly sweepStepDeg: number;
    } | null;
}

export const HIGH_RISE_SAMPLE: SampleSite = {
    name: highRise.name,
    dxf: highRiseDxf,
    lift: { mastX: 45, mastY: 51, loadT: 2, radiusM: 20, clearanceM: highRise.power_line.clearance_m, heightClearanceM: 5 },
    mobileBoom: {
        x: 10,
        y: 10,
        boomLengthM: 20,
        boomRadiusM: 0.5,
        elevationDeg: 30,
        slewDeg: 35,
        buildingClearanceM: 2,
        sweepStartDeg: 0,
        sweepEndDeg: 90,
        sweepStepDeg: 5,
    },
};

export const LOW_RISE_SAMPLE: SampleSite = {
    name: lowRise.name,
    dxf: lowRiseDxf,
    lift: {
        mastX: lowRise.example_lift.mast_x,
        mastY: lowRise.example_lift.mast_y,
        loadT: lowRise.example_lift.load_t,
        radiusM: lowRise.example_lift.radius_m,
        clearanceM: lowRise.power_line.clearance_m,
        heightClearanceM: lowRise.example_lift.height_clearance_m,
    },
    mobileBoom: null,
};
