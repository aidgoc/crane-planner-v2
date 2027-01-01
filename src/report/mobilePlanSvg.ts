import type { SiteScene } from "../scene/sceneModel";
import type { Point2DM } from "../scene/units";
import type { MobileBoomPose } from "../mobile/minDistance";
import { INDICATIVE_BOOM_PIVOT_OFFSET_M } from "../mobile/minDistance";
import type { SwingSweepResult } from "../mobile/swingSweep";
import type { MobileLiftCheckInput } from "../mobile/liftCheck";

const WIDTH_PX = 640;
const HEIGHT_PX = 460;
const PADDING_PX = 22;
const SCALE_BAR_STEPS_M = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

export interface MobilePlanDrawing {
    readonly svg: string;
    readonly key: readonly string[];
}

function formatPx(value: number): string {
    return value.toFixed(1);
}

function polygonSvg(
    kind: string,
    points: readonly Point2DM[],
    fill: string,
    stroke: string,
    toX: (x: number) => number,
    toY: (y: number) => number,
): string {
    const coordinates = points.map((point) => `${formatPx(toX(point.x))},${formatPx(toY(point.y))}`).join(" ");
    return `<polygon data-kind="${kind}" points="${coordinates}" fill="${fill}" stroke="${stroke}"/>`;
}

/** North-up schematic of the mobile crane, lift points, and imported site features. */
export function drawMobilePlan(
    scene: SiteScene,
    boom: MobileBoomPose,
    sweep?: SwingSweepResult,
    lift?: MobileLiftCheckInput,
): MobilePlanDrawing {
    const reachM = boom.boomLengthM + (boom.pivotOffsetM ?? INDICATIVE_BOOM_PIVOT_OFFSET_M);
    const points: Point2DM[] = [
        ...scene.boundary.closedPolygonM,
        ...Object.values(scene.buildings).flatMap((building) => building.polygonM),
        ...Object.values(scene.supplyZones).flatMap((zone) => zone.polygonM),
        ...scene.noGoZones.flatMap((zone) => [
            { x: zone.centerM.x - zone.radiusM, y: zone.centerM.y - zone.radiusM },
            { x: zone.centerM.x + zone.radiusM, y: zone.centerM.y + zone.radiusM },
        ]),
        { x: boom.positionM.x - reachM, y: boom.positionM.y - reachM },
        { x: boom.positionM.x + reachM, y: boom.positionM.y + reachM },
    ];
    scene.powerLines.forEach((line) => points.push({ x: line.xM, y: boom.positionM.y }));
    if (scene.road) {
        points.push(
            { x: boom.positionM.x, y: scene.road.yFromM },
            { x: boom.positionM.x, y: scene.road.yToM },
        );
    }
    if (lift) points.push(lift.pickM, lift.setM);

    const minX = Math.min(...points.map((point) => point.x));
    const maxX = Math.max(...points.map((point) => point.x));
    const minY = Math.min(...points.map((point) => point.y));
    const maxY = Math.max(...points.map((point) => point.y));
    const scale = Math.min(
        (WIDTH_PX - 2 * PADDING_PX) / Math.max(maxX - minX, 1),
        (HEIGHT_PX - 2 * PADDING_PX) / Math.max(maxY - minY, 1),
    );
    const toX = (x: number): number => WIDTH_PX / 2 + (x - (minX + maxX) / 2) * scale;
    const toY = (y: number): number => HEIGHT_PX / 2 - (y - (minY + maxY) / 2) * scale;
    const shapes: string[] = [];
    const labels: string[] = [];
    const key: string[] = [];

    function addNumber(x: number, y: number, label: string): void {
        key.push(label);
        const text = `<text x="${formatPx(x + 5)}" y="${formatPx(y + 15)}" `
            + `fill="#111827" stroke="#fff" stroke-width="3" paint-order="stroke">${key.length}</text>`;
        labels.push(text);
    }

    function numberPolygon(polygon: readonly Point2DM[], label: string): void {
        const left = Math.min(...polygon.map((point) => toX(point.x)));
        const top = Math.min(...polygon.map((point) => toY(point.y)));
        addNumber(left, top, label);
    }

    if (scene.road) {
        const top = toY(Math.max(scene.road.yFromM, scene.road.yToM));
        const height = Math.abs(scene.road.yToM - scene.road.yFromM) * scale;
        shapes.push(
            `<rect data-kind="road" x="0" y="${formatPx(top)}" width="${WIDTH_PX}" height="${formatPx(height)}" fill="#e5e7eb"/>`,
        );
        addNumber(PADDING_PX, top, "Road");
    }

    shapes.push(polygonSvg("boundary", scene.boundary.closedPolygonM, "none", "#111827", toX, toY));
    for (const building of Object.values(scene.buildings)) {
        shapes.push(polygonSvg("building", building.polygonM, "#dbeafe", "#1d4ed8", toX, toY));
        numberPolygon(building.polygonM, building.label);
    }
    for (const zone of Object.values(scene.supplyZones)) {
        shapes.push(polygonSvg("supply-zone", zone.polygonM, "#dcfce7", "#15803d", toX, toY));
        numberPolygon(zone.polygonM, zone.label);
    }
    for (const zone of scene.noGoZones) {
        const circle = `<circle data-kind="no-go" cx="${formatPx(toX(zone.centerM.x))}" `
            + `cy="${formatPx(toY(zone.centerM.y))}" r="${formatPx(zone.radiusM * scale)}" `
            + `fill="#fee2e2" stroke="#b91c1c" stroke-dasharray="3 2"/>`;
        shapes.push(circle);
        addNumber(toX(zone.centerM.x + zone.radiusM), toY(zone.centerM.y + zone.radiusM), zone.label);
    }
    scene.powerLines.forEach((line, index) => {
        const x = formatPx(toX(line.xM));
        const powerLine = `<line data-kind="power-line" x1="${x}" y1="0" x2="${x}" `
            + `y2="${HEIGHT_PX}" stroke="#c2410c" stroke-width="2" stroke-dasharray="8 4"/>`;
        shapes.push(powerLine);
        addNumber(toX(line.xM), HEIGHT_PX - 24, `Power line ${index + 1}`);
    });

    const angleRad = (boom.slewDeg * Math.PI) / 180;
    const centreX = toX(boom.positionM.x);
    const centreY = toY(boom.positionM.y);
    const tipX = toX(boom.positionM.x + reachM * Math.cos(angleRad));
    const tipY = toY(boom.positionM.y + reachM * Math.sin(angleRad));
    const boomLine = `<line data-kind="boom" x1="${formatPx(centreX)}" y1="${formatPx(centreY)}" `
        + `x2="${formatPx(tipX)}" y2="${formatPx(tipY)}" stroke="#b45309" stroke-width="4"/>`;
    const craneMarker = `<circle data-kind="crane" cx="${formatPx(centreX)}" `
        + `cy="${formatPx(centreY)}" r="5" fill="#b45309"/>`;
    shapes.push(boomLine, craneMarker);

    if (sweep) {
        const startRad = (sweep.startSlewDeg * Math.PI) / 180;
        const endRad = (sweep.endSlewDeg * Math.PI) / 180;
        const arcRadiusPx = reachM * scale;
        const largeArc = Math.abs(sweep.spanDeg) > 180 ? 1 : 0;
        const sweepDirection = sweep.spanDeg >= 0 ? 0 : 1;
        const startX = formatPx(centreX + arcRadiusPx * Math.cos(startRad));
        const startY = formatPx(centreY - arcRadiusPx * Math.sin(startRad));
        const endX = formatPx(centreX + arcRadiusPx * Math.cos(endRad));
        const endY = formatPx(centreY - arcRadiusPx * Math.sin(endRad));
        const arcPath = `M ${startX} ${startY} A ${formatPx(arcRadiusPx)} ${formatPx(arcRadiusPx)} `
            + `0 ${largeArc} ${sweepDirection} ${endX} ${endY}`;
        shapes.push(
            `<path data-kind="swing-arc" d="${arcPath}" fill="none" stroke="#b45309" `
                + `stroke-width="2" stroke-dasharray="5 3"/>`,
        );
    }

    if (lift) {
        for (const [kind, point] of [["pick", lift.pickM], ["set", lift.setM]] as const) {
            const fill = kind === "pick" ? "#15803d" : "#7e22ce";
            shapes.push(
                `<circle data-kind="${kind}" cx="${formatPx(toX(point.x))}" cy="${formatPx(toY(point.y))}" r="5" fill="${fill}"/>`,
            );
            addNumber(toX(point.x), toY(point.y), kind);
        }
    }

    const scaleBarM = SCALE_BAR_STEPS_M.filter((step) => step * scale <= WIDTH_PX / 5).at(-1) ?? 1;
    const scaleBarEndX = WIDTH_PX - 14;
    const scaleBarY = HEIGHT_PX - 12;
    const scalePath = `M${formatPx(scaleBarEndX - scaleBarM * scale)} ${scaleBarY - 5} `
        + `v5 H${scaleBarEndX} v-5`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH_PX} ${HEIGHT_PX}" `
        + `width="${WIDTH_PX}" height="${HEIGHT_PX}" font-family="sans-serif" font-size="16">
<rect width="${WIDTH_PX}" height="${HEIGHT_PX}" fill="#fff"/>
${shapes.join("\n")}
${labels.join("\n")}
<path data-kind="north" d="M20 40 L26 14 L32 40 L26 34 Z"/><text x="26" y="54">N</text>
<path data-kind="scale" d="${scalePath}" fill="none" stroke="#111827" stroke-width="2"/>
<text x="${scaleBarEndX}" y="${scaleBarY - 10}" text-anchor="end">${scaleBarM} m</text>
</svg>`;
    return { svg, key };
}
