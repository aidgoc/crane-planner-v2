import { statedValue } from "../planning/towerPlan";
import type { TowerPlanInput } from "../planning/towerPlan";
import type { Point2DM } from "../scene/units";
import { isIssue33Model, resolveJibM, slewGeometryJibM } from "../tower/modelRules";

const WIDTH_PX = 640;
const HEIGHT_PX = 460;
const PADDING_PX = 22;
const SCALE_BAR_STEPS_M = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

/** Bounding-box area: enough to order the drawing, not a floor area. */
function spanM2(points: readonly Point2DM[]): number {
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
}

export interface TowerPlanDrawing {
    readonly svg: string;
    /** Feature names in the order of the numbers drawn on the plan, starting at 1. */
    readonly key: readonly string[];
    /** Whether the crane's slew circle, hook-radius circle and jib were drawn. */
    readonly craneGeometryDrawn: boolean;
}

/** North-up schematic of the assessed site and crane, drawn from the same input the checks used. */
export function drawTowerPlan(input: TowerPlanInput, slewDeg: number): TowerPlanDrawing {
    const { scene, crane, positionM: mast, radiusM } = input;
    const jibResolution = resolveJibM(crane, input.jibM);
    // Keep the existing drawing fallback for exact-jib models when the
    // requested jib is unpublished; Issue #33 models do not draw an
    // unresolved jib.
    const jibM = jibResolution.ok
        ? slewGeometryJibM(jibResolution)
        : isIssue33Model(crane) ? null : input.jibM;
    const drawsCrane = crane.craneType === "trolley-jib" && jibM !== null;
    const slewRadiusM = Math.max(jibM ?? 0, statedValue(crane.dimensions.counterJibRadiusM) ?? 0);
    const reachM = drawsCrane ? slewRadiusM : 0;

    const points: Point2DM[] = [
        ...scene.boundary.closedPolygonM,
        ...Object.values(scene.buildings).flatMap((building) => building.polygonM),
        ...Object.values(scene.supplyZones).flatMap((zone) => zone.polygonM),
        ...scene.noGoZones.flatMap(({ centerM, radiusM: r }) => [
            { x: centerM.x - r, y: centerM.y - r },
            { x: centerM.x + r, y: centerM.y + r },
        ]),
        ...scene.powerLines.map((line) => ({ x: line.xM, y: mast.y })),
        { x: mast.x - reachM, y: mast.y - reachM },
        { x: mast.x + reachM, y: mast.y + reachM },
    ];
    if (scene.road) points.push({ x: mast.x, y: scene.road.yFromM }, { x: mast.x, y: scene.road.yToM });
    const minX = Math.min(...points.map((point) => point.x));
    const maxX = Math.max(...points.map((point) => point.x));
    const minY = Math.min(...points.map((point) => point.y));
    const maxY = Math.max(...points.map((point) => point.y));
    const scale = Math.min(
        (WIDTH_PX - 2 * PADDING_PX) / Math.max(maxX - minX, 1),
        (HEIGHT_PX - 2 * PADDING_PX) / Math.max(maxY - minY, 1),
    );
    const px = (value: number): string => value.toFixed(1);
    const toX = (x: number): number => WIDTH_PX / 2 + (x - (minX + maxX) / 2) * scale;
    const toY = (y: number): number => HEIGHT_PX / 2 - (y - (minY + maxY) / 2) * scale;

    const polygon = (kind: string, polygonM: readonly Point2DM[], style: string): string =>
        `<polygon data-kind="${kind}" points="${polygonM.map((point) => `${px(toX(point.x))},${px(toY(point.y))}`).join(" ")}" ${style}/>`;
    const circle = (kind: string, centre: Point2DM, radius: number, style: string): string =>
        `<circle data-kind="${kind}" cx="${px(toX(centre.x))}" cy="${px(toY(centre.y))}" r="${px(radius * scale)}" ${style}/>`;
    const key: string[] = [];
    // Site labels are long and footprints nest, so each feature gets a number at its own north-west corner.
    const number = (cornerXPx: number, cornerYPx: number, name: string): void => {
        key.push(name);
        labels.push(`<text x="${px(cornerXPx + 5)}" y="${px(cornerYPx + 16)}" fill="#111827" stroke="#fff" stroke-width="3" paint-order="stroke">${key.length}</text>`);
    };
    const numberPolygon = (polygonM: readonly Point2DM[], name: string): void =>
        number(toX(Math.min(...polygonM.map((point) => point.x))), toY(Math.max(...polygonM.map((point) => point.y))), name);

    const shapes: string[] = [];
    const labels: string[] = [];
    if (scene.road) {
        const top = toY(Math.max(scene.road.yFromM, scene.road.yToM));
        const height = Math.abs(scene.road.yToM - scene.road.yFromM) * scale;
        shapes.push(`<rect data-kind="road" x="0" y="${px(top)}" width="${WIDTH_PX}" height="${px(height)}" fill="#e5e7eb"/>`);
        labels.push(`<text x="${PADDING_PX}" y="${px(top + height / 2)}" dominant-baseline="middle" fill="#4b5563">Road</text>`);
    }
    shapes.push(polygon("boundary", scene.boundary.closedPolygonM, 'fill="none" stroke="#111827" stroke-width="2"'));
    for (const zone of Object.values(scene.supplyZones)) {
        shapes.push(polygon("supply-zone", zone.polygonM, 'fill="#dcfce7" stroke="#15803d"'));
        numberPolygon(zone.polygonM, zone.label);
    }
    // Largest first, so a podium never hides the tower standing on it.
    for (const building of Object.values(scene.buildings).sort((a, b) => spanM2(b.polygonM) - spanM2(a.polygonM))) {
        const noOversail = building.oversailRule === "no_oversail";
        const style = noOversail
            ? 'fill="#fecaca" stroke="#b91c1c" stroke-width="2"'
            : building.kind === "neighbour" ? 'fill="#e9d5ff" stroke="#7e22ce"' : 'fill="#dbeafe" stroke="#1d4ed8"';
        shapes.push(polygon(noOversail ? "no-oversail" : building.kind, building.polygonM, style));
        numberPolygon(building.polygonM, building.label);
    }
    for (const zone of scene.noGoZones) {
        shapes.push(circle("no-go", zone.centerM, zone.radiusM, 'fill="#fee2e2" stroke="#b91c1c" stroke-dasharray="3 2"'));
        number(toX(zone.centerM.x + zone.radiusM), toY(zone.centerM.y + zone.radiusM), zone.label);
    }
    scene.powerLines.forEach((line, index) => {
        const x = px(toX(line.xM));
        shapes.push(`<line data-kind="power-line" x1="${x}" y1="0" x2="${x}" y2="${HEIGHT_PX}" stroke="#c2410c" stroke-width="2" stroke-dasharray="8 4"/>`);
        number(toX(line.xM), HEIGHT_PX - 24, `Power line ${index + 1}`);
    });
    if (drawsCrane && jibM !== null) {
        const angle = (slewDeg * Math.PI) / 180;
        shapes.push(
            circle("slew", mast, slewRadiusM, 'fill="none" stroke="#b45309" stroke-width="2"'),
            circle("hook-radius", mast, radiusM, 'fill="none" stroke="#b45309" stroke-dasharray="4 3"'),
            `<line data-kind="jib" x1="${px(toX(mast.x))}" y1="${px(toY(mast.y))}" x2="${px(toX(mast.x + jibM * Math.cos(angle)))}" y2="${px(toY(mast.y + jibM * Math.sin(angle)))}" stroke="#b45309" stroke-width="3"/>`,
        );
    }
    shapes.push(`<rect data-kind="mast" x="${px(toX(mast.x) - 5)}" y="${px(toY(mast.y) - 5)}" width="10" height="10" fill="#b45309" stroke="#111827"/>`);

    const barM = Math.max(1, ...SCALE_BAR_STEPS_M.filter((step) => step * scale <= WIDTH_PX / 5));
    const barEnd = WIDTH_PX - 14;
    const barY = HEIGHT_PX - 12;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH_PX} ${HEIGHT_PX}" width="${WIDTH_PX}" height="${HEIGHT_PX}" font-family="sans-serif" font-size="16">
<rect width="${WIDTH_PX}" height="${HEIGHT_PX}" fill="#fff"/>
${shapes.join("\n")}
${labels.join("\n")}
<path data-kind="north" d="M20 40 L26 14 L32 40 L26 34 Z" fill="#111827"/><text x="26" y="54" text-anchor="middle">N</text>
<path data-kind="scale" d="M${px(barEnd - barM * scale)} ${barY - 5} v5 H${barEnd} v-5" fill="none" stroke="#111827" stroke-width="2"/>
<text x="${barEnd}" y="${barY - 10}" text-anchor="end" stroke="#fff" stroke-width="3" paint-order="stroke">${barM} m</text>
</svg>`;
    return { svg, key, craneGeometryDrawn: drawsCrane };
}
