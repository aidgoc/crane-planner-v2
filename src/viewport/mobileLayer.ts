/**
 * M6: 3D viewport geometry for the mobile crane boom solid and red clearance highlights.
 *
 * Units are metres; application coordinates (X-East, Y-North, Z-Up) are mapped
 * to Three.js coordinates (X-East, Y-Up, Z-South) via `appToThree`.
 *
 * No code is copied from earlier cycles, Chili3D, or any external CAD base.
 */

import * as THREE from "three";
import type { BoomClearanceResult, ObstacleDistanceResult } from "../mobile/minDistance";
import { appToThree } from "../utils/coordinates";

const BOOM_CLEAR_COLOR = 0xffbf47;
const BOOM_ALERT_COLOR = 0xff2d44;
const HIGHLIGHT_FILL_COLOR = 0xff2233;
const HIGHLIGHT_EDGE_COLOR = 0xff4d5e;
const SLEW_RING_COLOR = 0xffdf55;
const SWEEP_SECTOR_COLOR = 0x38bdf8;
const GROUND_OFFSET_M = 0.04; // Drawing-only offset above ground plane to prevent z-fighting.
const POWER_LINE_HIGHLIGHT_THICKNESS_M = 0.12; // Drawing-only thickness for zero-width power-line wall.

export interface SweepSectorOverlay {
    readonly startSlewDeg: number;
    readonly spanDeg: number;
}

function tag<T extends THREE.Object3D>(object: T, kind: string, id: string): T {
    object.userData = { ...object.userData, kind, id };
    return object;
}

function buildObstacleHighlight(obstacle: ObstacleDistanceResult): THREE.Group {
    const group = new THREE.Group();
    const { min, max } = obstacle.box;
    const sizeX = Math.max(max.x - min.x, POWER_LINE_HIGHLIGHT_THICKNESS_M);
    const sizeY = Math.max(max.y - min.y, POWER_LINE_HIGHLIGHT_THICKNESS_M);
    const sizeZ = Math.max(max.z - min.z, POWER_LINE_HIGHLIGHT_THICKNESS_M);
    const center = appToThree({
        x: (min.x + max.x) / 2,
        y: (min.y + max.y) / 2,
        z: (min.z + max.z) / 2,
    });

    // Application (X-East, Y-North, Z-Up) -> Three.js (X-East, Y-Up, Z-South):
    // BoxGeometry(width = X, height = Z_up, depth = Y_north).
    const boxGeometry = new THREE.BoxGeometry(sizeX, sizeZ, sizeY);
    const fillMaterial = new THREE.MeshBasicMaterial({
        color: HIGHLIGHT_FILL_COLOR,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
    });
    const fill = new THREE.Mesh(boxGeometry, fillMaterial);
    fill.position.set(center.x, center.y, center.z);
    group.add(tag(fill, "clearance-highlight-fill", obstacle.id));

    const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(boxGeometry),
        new THREE.LineBasicMaterial({ color: HIGHLIGHT_EDGE_COLOR }),
    );
    edges.position.set(center.x, center.y, center.z);
    group.add(tag(edges, "clearance-highlight-edges", obstacle.id));

    return group;
}

/**
 * Builds the 3D Three.js group for a mobile crane boom cylinder, its working-radius
 * reference ring, optional swing-sweep sector arc (M7), and red highlights on any
 * obstacles under the clearance limit.
 */
export function buildMobileBoomGroup(
    result: BoomClearanceResult,
    sweepSector?: SweepSectorOverlay,
): THREE.Group {
    const group = new THREE.Group();
    group.name = "Mobile boom (M6)";
    group.userData.underClearance = result.underClearance;
    group.userData.collides = result.collides;

    const { boom } = result;
    const footThree = appToThree(boom.footM);
    const tipThree = appToThree(boom.tipM);
    const footVec = new THREE.Vector3(footThree.x, footThree.y, footThree.z);
    const tipVec = new THREE.Vector3(tipThree.x, tipThree.y, tipThree.z);
    const axis = new THREE.Vector3().subVectors(tipVec, footVec);
    const length = axis.length();

    const boomColor = result.underClearance ? BOOM_ALERT_COLOR : BOOM_CLEAR_COLOR;
    const radius = Math.max(boom.pose.boomRadiusM, 0.05);
    const boomGeometry = new THREE.CylinderGeometry(radius, radius, length, 24);
    const boomMaterial = new THREE.MeshStandardMaterial({
        color: boomColor,
        roughness: 0.45,
        metalness: 0.25,
    });
    const boomMesh = new THREE.Mesh(boomGeometry, boomMaterial);
    const midpoint = new THREE.Vector3().addVectors(footVec, tipVec).multiplyScalar(0.5);
    boomMesh.position.copy(midpoint);
    if (length > 0) {
        boomMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.clone().normalize());
    }
    group.add(tag(boomMesh, "mobile-boom", "boom"));

    // Working-radius circle around slew centre (cx, cy).
    const slewOrigin = appToThree({
        x: boom.pose.positionM.x,
        y: boom.pose.positionM.y,
        z: GROUND_OFFSET_M,
    });
    const ringRadius = Math.max(boom.horizontalRadiusM, 0.25);
    const circleGeometry = new THREE.CircleGeometry(ringRadius, 64);
    circleGeometry.rotateX(-Math.PI / 2);
    circleGeometry.translate(slewOrigin.x, slewOrigin.y, slewOrigin.z);
    group.add(
        tag(
            new THREE.LineSegments(
                new THREE.EdgesGeometry(circleGeometry),
                new THREE.LineBasicMaterial({
                    color: result.underClearance ? HIGHLIGHT_EDGE_COLOR : SLEW_RING_COLOR,
                }),
            ),
            "mobile-slew-circle",
            "slew",
        ),
    );

    for (const obstacle of result.obstacles) {
        if (!obstacle.highlightRed) continue;
        group.add(tag(buildObstacleHighlight(obstacle), "clearance-highlight", obstacle.id));
    }

    if (sweepSector && sweepSector.spanDeg !== 0) {
        const steps = Math.max(8, Math.min(72, Math.ceil(Math.abs(sweepSector.spanDeg) / 5)));
        const vertices: number[] = [];
        const cx = boom.pose.positionM.x;
        const cy = boom.pose.positionM.y;
        const startPos = appToThree({
            x: cx + ringRadius * Math.cos((sweepSector.startSlewDeg * Math.PI) / 180),
            y: cy + ringRadius * Math.sin((sweepSector.startSlewDeg * Math.PI) / 180),
            z: GROUND_OFFSET_M * 1.5,
        });
        vertices.push(slewOrigin.x, GROUND_OFFSET_M * 1.5, slewOrigin.z, startPos.x, startPos.y, startPos.z);

        let prev = startPos;
        for (let i = 1; i <= steps; i += 1) {
            const angleRad = ((sweepSector.startSlewDeg + (sweepSector.spanDeg * i) / steps) * Math.PI) / 180;
            const next = appToThree({
                x: cx + ringRadius * Math.cos(angleRad),
                y: cy + ringRadius * Math.sin(angleRad),
                z: GROUND_OFFSET_M * 1.5,
            });
            vertices.push(prev.x, prev.y, prev.z, next.x, next.y, next.z);
            prev = next;
        }
        vertices.push(prev.x, prev.y, prev.z, slewOrigin.x, GROUND_OFFSET_M * 1.5, slewOrigin.z);

        const sectorGeom = new THREE.BufferGeometry();
        sectorGeom.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
        group.add(
            tag(
                new THREE.LineSegments(
                    sectorGeom,
                    new THREE.LineBasicMaterial({ color: SWEEP_SECTOR_COLOR }),
                ),
                "mobile-sweep-sector",
                "sweep-sector",
            ),
        );
    }

    return group;
}
