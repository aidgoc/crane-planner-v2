import { readFileSync } from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { importSiteFromDxf } from '../src/site';
import { buildSiteGroup } from '../src/viewport/siteLayer';

const sampleDxf = readFileSync(path.resolve(import.meta.dirname, '../data/sample-site/sample-site.dxf'), 'utf-8');

function boundsOf(object: THREE.Object3D): THREE.Box3 {
    object.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(object);
}

describe('site viewport layer', () => {
    test('renders site geometry at converted world coordinates and highlights no-oversail neighbour', () => {
        const scene = importSiteFromDxf(sampleDxf);
        const group = buildSiteGroup(scene);
        const tower = group.children.find((child) => child.userData.id === 'tower_a' && child.userData.kind === 'building');
        expect(tower).toBeDefined();
        const towerBounds = boundsOf(tower!);
        expect(towerBounds.min.x).toBeCloseTo(25, 3);
        expect(towerBounds.max.x).toBeCloseTo(65, 3);
        expect(towerBounds.min.y).toBeCloseTo(0, 3);
        expect(towerBounds.max.y).toBeCloseTo(75, 3);
        expect(towerBounds.min.z).toBeCloseTo(-42, 3);
        expect(towerBounds.max.z).toBeCloseTo(-20, 3);

        const boundary = group.children.find((child) => child.userData.kind === 'boundary');
        expect(boundary).toBeInstanceOf(THREE.LineSegments);
        const boundaryBounds = boundsOf(boundary!);
        expect(boundaryBounds.max.x - boundaryBounds.min.x).toBeCloseTo(90, 3);
        expect(boundaryBounds.max.z - boundaryBounds.min.z).toBeCloseTo(72, 3);

        const neighbour = scene.buildings.nb_north;
        expect(neighbour?.oversailRule).toBe('no_oversail');
        const noOversail = group.children.find((child) => child.userData.id === 'nb_north' && child.userData.kind === 'building');
        expect(noOversail).toBeDefined();
        expect((noOversail as THREE.Mesh).material).toBeInstanceOf(THREE.MeshStandardMaterial);
        expect(((noOversail as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xff3355);
    });

    test('unknown building height renders only an outline', () => {
        const scene = importSiteFromDxf(sampleDxf.replace('TOWER A  G+24  75.0 m', 'TOWER A  G+24'));
        const group = buildSiteGroup(scene);
        expect(group.children.some((child) => child.userData.id === 'tower_a' && child.userData.kind === 'building')).toBe(false);
        const outline = group.children.find((child) => child.userData.id === 'tower_a' && child.userData.kind === 'building-outline');
        expect(outline).toBeInstanceOf(THREE.LineSegments);
        expect(outline?.userData.heightUnknown).toBe(true);
    });

    test.each([0, 1])('draws the power line across the plot when the drawing has %i poles', (poleCount) => {
        const scene = importSiteFromDxf(sampleDxf);
        const powerLines = scene.powerLines.map((line) => ({ ...line, poleCentersM: line.poleCentersM.slice(0, poleCount) }));
        const group = buildSiteGroup({ ...scene, powerLines });
        const wire = boundsOf(group.children.find((child) => child.userData.kind === 'power-line')!);
        expect(wire.min.x).toBeCloseTo(-9, 3);
        expect(wire.max.x).toBeCloseTo(-9, 3);
        expect(wire.min.z).toBeCloseTo(-72, 3);
        expect(wire.max.z).toBeCloseTo(0, 3);
    });
});
