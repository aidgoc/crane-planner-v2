import * as THREE from 'three';
import type { SiteScene, BuildingModel } from '../scene/sceneModel';
import { appToThree } from '../utils/coordinates';

const GROUND_OFFSET_M = 0.03; // Drawing-only spacing so flat layers do not flicker.
const DRAWING_THICKNESS_M = 1.2; // Drawing-only thickness; not a crane dimension.

function lineLoop(points: readonly { x: number; y: number }[], heightM: number, color: number): THREE.LineSegments {
    const vertices: number[] = [];
    points.forEach((point, index) => {
        const next = points[(index + 1) % points.length];
        if (!next) return;
        const a = appToThree({ x: point.x, y: point.y, z: heightM });
        const b = appToThree({ x: next.x, y: next.y, z: heightM });
        vertices.push(a.x, a.y, a.z, b.x, b.y, b.z);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color }));
}

function tag<T extends THREE.Object3D>(object: T, kind: string, id: string): T {
    object.userData = { ...object.userData, kind, id };
    return object;
}

function polygonShape(points: readonly { x: number; y: number }[]): THREE.Shape {
    const shape = new THREE.Shape();
    points.forEach((point, index) => {
        if (index === 0) shape.moveTo(point.x, point.y);
        else shape.lineTo(point.x, point.y);
    });
    shape.closePath();
    return shape;
}

function buildingColor(building: BuildingModel): number {
    if (building.oversailRule === 'no_oversail') return 0xff3355;
    switch (building.kind) {
        case 'proposed': return 0x4f9cff;
        case 'temp_works': return 0xffb347;
        case 'neighbour': return 0x9b8cff;
    }
}

export function buildSiteGroup(scene: SiteScene): THREE.Group {
    const group = new THREE.Group();
    group.add(tag(lineLoop(scene.boundary.closedPolygonM, GROUND_OFFSET_M, 0xe8edf5), 'boundary', scene.boundary.layer));

    for (const building of Object.values(scene.buildings)) {
        const color = buildingColor(building);
        const outline = tag(lineLoop(building.polygonM, GROUND_OFFSET_M * 2, color), 'building-outline', building.id);
        if (building.heightM === null) outline.userData.heightUnknown = true;
        group.add(outline);
        if (building.heightM === null) continue;

        const geometry = new THREE.ExtrudeGeometry(polygonShape(building.polygonM), {
            depth: building.heightM,
            bevelEnabled: false,
        });
        geometry.rotateX(-Math.PI / 2);
        const material = new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.45, side: THREE.DoubleSide });
        const mesh = tag(new THREE.Mesh(geometry, material), 'building', building.id);
        mesh.userData.oversailRule = building.oversailRule;
        group.add(mesh);
        const edges = new THREE.EdgesGeometry(geometry);
        group.add(tag(new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color })), 'building-edges', building.id));
    }

    for (const zone of Object.values(scene.supplyZones)) {
        const shape = polygonShape(zone.polygonM);
        const geometry = new THREE.ShapeGeometry(shape);
        geometry.rotateX(-Math.PI / 2);
        geometry.translate(0, GROUND_OFFSET_M * 3, 0);
        const fill = tag(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0x38c98b, transparent: true, opacity: 0.2, side: THREE.DoubleSide })), 'supply-zone', zone.id);
        const outline = tag(lineLoop(zone.polygonM, GROUND_OFFSET_M * 4, 0x38c98b), 'supply-zone-outline', zone.id);
        group.add(fill, outline);
    }

    scene.noGoZones.forEach((zone) => {
        const geometry = new THREE.CircleGeometry(zone.radiusM, 48);
        geometry.rotateX(-Math.PI / 2);
        const center = appToThree({ x: zone.centerM.x, y: zone.centerM.y, z: GROUND_OFFSET_M * 5 });
        geometry.translate(center.x, center.y, center.z);
        group.add(tag(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0xff4444, transparent: true, opacity: 0.22, side: THREE.DoubleSide })), 'no-go-zone', zone.id));
    });

    if (scene.road) {
        const bounds = scene.boundary.closedPolygonM;
        const minX = Math.min(...bounds.map((point) => point.x));
        const maxX = Math.max(...bounds.map((point) => point.x));
        const points = [{ x: minX, y: scene.road.yFromM }, { x: maxX, y: scene.road.yFromM }, { x: maxX, y: scene.road.yToM }, { x: minX, y: scene.road.yToM }];
        const geometry = new THREE.ShapeGeometry(polygonShape(points));
        geometry.rotateX(-Math.PI / 2);
        geometry.translate(0, GROUND_OFFSET_M * 6, 0);
        group.add(tag(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0x687386, transparent: true, opacity: 0.3, side: THREE.DoubleSide })), 'road', scene.road.layer));
    }

    scene.powerLines.forEach((line, lineIndex) => {
        const poleCoords = line.poleCentersM.map((point) => appToThree({ x: point.x, y: point.y, z: GROUND_OFFSET_M * 7 }));
        const positions: number[] = [];
        poleCoords.forEach((point, index) => {
            const next = poleCoords[index + 1];
            if (next) positions.push(point.x, point.y, point.z, next.x, next.y, next.z);
        });
        if (positions.length === 0) {
            // Too few poles to join: draw the line across the plot, because the clearance check still uses it.
            const ys = scene.boundary.closedPolygonM.map((point) => point.y);
            const from = appToThree({ x: line.xM, y: Math.min(...ys), z: GROUND_OFFSET_M * 7 });
            const to = appToThree({ x: line.xM, y: Math.max(...ys), z: GROUND_OFFSET_M * 7 });
            positions.push(from.x, from.y, from.z, to.x, to.y, to.z);
        }
        const polePositions: number[] = [];
        poleCoords.forEach((point) => {
            polePositions.push(point.x - DRAWING_THICKNESS_M / 2, point.y, point.z, point.x + DRAWING_THICKNESS_M / 2, point.y, point.z);
            polePositions.push(point.x, point.y, point.z - DRAWING_THICKNESS_M / 2, point.x, point.y, point.z + DRAWING_THICKNESS_M / 2);
        });
        const poles = new THREE.BufferGeometry();
        poles.setAttribute('position', new THREE.Float32BufferAttribute(polePositions, 3));
        group.add(tag(new THREE.LineSegments(poles, new THREE.LineBasicMaterial({ color: 0xffcc33 })), 'power-poles', `${line.layer}-${lineIndex}`));
        const wire = new THREE.BufferGeometry();
        wire.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        group.add(tag(new THREE.LineSegments(wire, new THREE.LineBasicMaterial({ color: 0xffcc33 })), 'power-line', `${line.layer}-${lineIndex}`));
    });
    return group;
}

export function buildCraneGroup(options: { positionM: { x: number; y: number }; jibM: number; counterJibRadiusM: number | null; heightM: number | null }): THREE.Group {
    const group = new THREE.Group();
    group.userData.schematic = true;
    const origin = appToThree({ x: options.positionM.x, y: options.positionM.y, z: GROUND_OFFSET_M * 8 });
    const circleGeometry = new THREE.CircleGeometry(options.jibM, 64);
    circleGeometry.rotateX(-Math.PI / 2);
    circleGeometry.translate(origin.x, origin.y, origin.z);
    group.add(tag(new THREE.LineSegments(new THREE.EdgesGeometry(circleGeometry), new THREE.LineBasicMaterial({ color: 0xffdf55 })), 'slew-circle', 'slew'));
    if (options.heightM === null) {
        const marker = new THREE.Mesh(new THREE.CircleGeometry(DRAWING_THICKNESS_M, 24), new THREE.MeshBasicMaterial({ color: 0xffdf55, side: THREE.DoubleSide }));
        marker.geometry.rotateX(-Math.PI / 2);
        marker.position.copy(new THREE.Vector3(origin.x, origin.y, origin.z));
        group.add(tag(marker, 'mast-footprint', 'mast'));
        return group;
    }

    const base = new THREE.Vector3(origin.x, 0, origin.z);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(DRAWING_THICKNESS_M / 2, DRAWING_THICKNESS_M / 2, options.heightM, 8), new THREE.MeshStandardMaterial({ color: 0xffbf47 }));
    mast.position.set(base.x, options.heightM / 2, base.z);
    group.add(tag(mast, 'mast', 'mast'));
    const jib = new THREE.Mesh(new THREE.BoxGeometry(options.jibM, DRAWING_THICKNESS_M, DRAWING_THICKNESS_M), new THREE.MeshStandardMaterial({ color: 0xffbf47 }));
    jib.position.set(base.x + options.jibM / 2, options.heightM, base.z);
    group.add(tag(jib, 'jib', 'jib'));
    if (options.counterJibRadiusM !== null) {
        const counter = new THREE.Mesh(new THREE.BoxGeometry(options.counterJibRadiusM, DRAWING_THICKNESS_M, DRAWING_THICKNESS_M), new THREE.MeshStandardMaterial({ color: 0xe99b32 }));
        counter.position.set(base.x - options.counterJibRadiusM / 2, options.heightM, base.z);
        group.add(tag(counter, 'counter-jib', 'counter-jib'));
    }
    return group;
}
