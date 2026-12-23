import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { appToThree } from "../utils/coordinates";

export type SlewStatus = "PASS" | "REVIEW" | "FAIL";

export interface CraneRing {
    readonly kind: "ring-max-hook" | "ring-min-hook" | "ring-counter-jib" | "ring-exclusion";
    readonly label: string;
    readonly radiusM: number;
    readonly color: number;
}

export interface CraneLayerOptions {
    readonly positionM: { readonly x: number; readonly y: number };
    readonly jibM: number;
    /** 0 = east, counter-clockwise positive, as in the mobile planner. */
    readonly slewDeg: number;
    readonly hookRadiusM: number;
    readonly minHookRadiusM: number;
    readonly counterJibRadiusM: number | null;
    readonly mastWidthM: number | null;
    readonly heightM: number | null;
    readonly slewStatus: SlewStatus;
}

/** Display ring from the project backlog. No source states this radius, and no check uses it. */
export const BASE_EXCLUSION = {
    radiusM: 20,
    provenance: "INDICATIVE, display only",
} as const;

const MAX_HOOK_COLOR: Record<SlewStatus, number> = { PASS: 0xffdf55, REVIEW: 0xff9f2e, FAIL: 0xff3355 };

// Drawing-only sizes. None of these is a crane dimension.
const RING_WIDTH_M = 0.4;
const RING_HEIGHT_M = 0.3;
const FALLBACK_MAST_WIDTH_M = 1.2;
const STRUT_M = 0.14;
const HEAD_HEIGHT_M = 6;

export function craneRings(
    options: Pick<CraneLayerOptions, "jibM" | "minHookRadiusM" | "counterJibRadiusM" | "slewStatus">,
): CraneRing[] {
    const rings: CraneRing[] = [
        { kind: "ring-max-hook", label: "Maximum hook radius", radiusM: options.jibM, color: MAX_HOOK_COLOR[options.slewStatus] },
        { kind: "ring-min-hook", label: "Minimum hook radius", radiusM: options.minHookRadiusM, color: 0x5fd4ff },
    ];
    if (options.counterJibRadiusM !== null) {
        rings.push({ kind: "ring-counter-jib", label: "Counter-jib radius", radiusM: options.counterJibRadiusM, color: 0xc792ff });
    }
    rings.push({ kind: "ring-exclusion", label: `Base ring (${BASE_EXCLUSION.provenance})`, radiusM: BASE_EXCLUSION.radiusM, color: 0xffffff });
    return rings;
}

function strut(from: THREE.Vector3, to: THREE.Vector3, thicknessM = STRUT_M): THREE.BufferGeometry {
    const direction = to.clone().sub(from);
    const geometry = new THREE.BoxGeometry(direction.length(), thicknessM, thicknessM);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), direction.normalize()));
    const middle = from.clone().add(to).multiplyScalar(0.5);
    return geometry.translate(middle.x, middle.y, middle.z);
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
    const merged = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    return merged;
}

/** Square lattice along +x from 0 to exactly lengthM, centred on the x axis. */
function latticeAlongX(lengthM: number, widthM: number): THREE.BufferGeometry {
    const half = Math.max(0, (widthM - STRUT_M) / 2);
    const corners: readonly (readonly [number, number])[] = [[half, half], [half, -half], [-half, -half], [-half, half]];
    const bays = Math.max(1, Math.round(lengthM / (widthM * 1.5)));
    const inset = Math.min(STRUT_M, lengthM / 4);
    const station = (bay: number): number => inset + ((lengthM - 2 * inset) * bay) / bays;
    const parts: THREE.BufferGeometry[] = [];
    corners.forEach(([y, z], face) => {
        const next = corners[(face + 1) % corners.length] ?? [y, z];
        parts.push(strut(new THREE.Vector3(0, y, z), new THREE.Vector3(lengthM, y, z)));
        for (let bay = 0; bay < bays; bay += 1) {
            const [from, to] = bay % 2 === 0 ? [[y, z] as const, next] : [next, [y, z] as const];
            parts.push(strut(
                new THREE.Vector3(station(bay), from[0], from[1]),
                new THREE.Vector3(station(bay + 1), to[0], to[1]),
                STRUT_M / 2,
            ));
        }
    });
    return merge(parts);
}

function part(kind: string, geometry: THREE.BufferGeometry, color: number): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color }));
    mesh.userData = { kind, id: kind };
    return mesh;
}

function buildRing(ring: CraneRing, center: { x: number; z: number }): THREE.Mesh {
    const inner = Math.max(0, ring.radiusM - RING_WIDTH_M / 2);
    const geometry = new THREE.RingGeometry(inner, ring.radiusM + RING_WIDTH_M / 2, 128).rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({ color: ring.color, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    mesh.position.set(center.x, RING_HEIGHT_M, center.z);
    mesh.userData = { kind: ring.kind, id: ring.kind, radiusM: ring.radiusM };
    return mesh;
}

function buildUpperworks(options: CraneLayerOptions, heightM: number, widthM: number): THREE.Group {
    const group = new THREE.Group();
    group.userData = { kind: "upperworks", id: "upperworks" };
    const middleY = widthM / 2;
    group.add(part("jib", latticeAlongX(options.jibM, widthM).translate(0, middleY, 0), 0xffbf47));

    const headTop = new THREE.Vector3(0, widthM + HEAD_HEIGHT_M, 0);
    const head = [
        strut(new THREE.Vector3(0, 0, 0), headTop, STRUT_M * 3),
        strut(headTop, new THREE.Vector3(options.jibM * 0.65, widthM, 0), STRUT_M / 2),
    ];
    if (options.counterJibRadiusM !== null) {
        const radiusM = options.counterJibRadiusM;
        const ballastM = Math.min(2.5, radiusM / 3);
        const counterJib = latticeAlongX(radiusM, widthM).rotateY(Math.PI).translate(0, middleY, 0);
        const ballast = new THREE.BoxGeometry(ballastM, widthM * 1.6, widthM * 1.4).translate(-radiusM + ballastM / 2, 0, 0);
        group.add(part("counter-jib", merge([counterJib, ballast]), 0xe99b32));
        head.push(strut(headTop, new THREE.Vector3(-radiusM * 0.85, widthM, 0), STRUT_M / 2));
    }
    group.add(part("tower-head", merge(head), 0xe99b32));

    const hookDropM = heightM / 2;
    const trolley = part("trolley", new THREE.BoxGeometry(1.4, 0.5, widthM * 1.2), 0x172436);
    trolley.position.set(options.hookRadiusM, -0.25, 0);
    const hook = part("hook", merge([
        strut(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -hookDropM, 0), STRUT_M / 2),
        new THREE.BoxGeometry(0.9, 1.1, 0.9).translate(0, -hookDropM, 0),
    ]), 0xff5a36);
    hook.position.set(options.hookRadiusM, 0, 0);
    group.add(trolley, hook);
    return group;
}

/** Schematic crane: radii and stated sizes come from the catalogue, the rest is drawing only. */
export function buildCraneGroup(options: CraneLayerOptions): THREE.Group {
    const group = new THREE.Group();
    group.userData.schematic = true;
    const base = appToThree({ x: options.positionM.x, y: options.positionM.y, z: 0 });
    for (const ring of craneRings(options)) group.add(buildRing(ring, base));

    if (options.heightM === null) {
        const marker = new THREE.Mesh(
            new THREE.CircleGeometry(FALLBACK_MAST_WIDTH_M, 24).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({ color: 0xffdf55, side: THREE.DoubleSide }),
        );
        marker.position.set(base.x, RING_HEIGHT_M, base.z);
        marker.userData = { kind: "mast-footprint", id: "mast" };
        group.add(marker);
        return group;
    }

    const widthM = options.mastWidthM ?? FALLBACK_MAST_WIDTH_M;
    const mast = part("mast", latticeAlongX(options.heightM, widthM).rotateZ(Math.PI / 2), 0xffbf47);
    mast.position.set(base.x, 0, base.z);
    const upperworks = buildUpperworks(options, options.heightM, widthM);
    upperworks.position.set(base.x, options.heightM, base.z);
    upperworks.rotation.y = THREE.MathUtils.degToRad(options.slewDeg);
    group.add(mast, upperworks);
    return group;
}
