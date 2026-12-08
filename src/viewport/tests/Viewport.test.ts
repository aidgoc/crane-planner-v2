import { describe, it, expect } from 'vitest';
import { appToThree, appToThreeDirection, threeToApp, Vec3 } from '../../utils/coordinates';

describe('Viewport Coordinate Integration', () => {
  const approx = (a: number, b: number, eps = 1e-10) => expect(Math.abs(a - b)).toBeLessThan(eps);
  const vecEq = (a: Vec3, b: Vec3) => {
    approx(a.x, b.x);
    approx(a.y, b.y);
    approx(a.z, b.z);
  };

  it('converts camera position from app to three coordinates', () => {
    const appPos = { x: 10, y: 20, z: 30 };
    const threePos = appToThree(appPos);
    vecEq(threePos, { x: 10, y: 30, z: -20 });
  });

  it('converts target position from app to three coordinates', () => {
    const appPos = { x: 5, y: 15, z: 25 };
    const threePos = appToThree(appPos);
    vecEq(threePos, { x: 5, y: 25, z: -15 });
  });

  it('round-trips camera position through three coordinates', () => {
    const original: Vec3 = { x: 7, y: 13, z: 29 };
    const three = appToThree(original);
    const back = threeToApp(three);
    vecEq(back, original);
  });

  it('converts direction vectors correctly for camera orientation', () => {
    const appDir = { x: 1, y: 0, z: 0 };
    const threeDir = appToThreeDirection(appDir);
    vecEq(threeDir, { x: 1, y: 0, z: 0 });
  });

  it('converts up direction (Z-up in app -> Y-up in three)', () => {
    const appDir = { x: 0, y: 0, z: 1 };
    const threeDir = appToThreeDirection(appDir);
    vecEq(threeDir, { x: 0, y: 1, z: 0 });
  });

  it('converts north direction (Y-north in app -> Z-south in three)', () => {
    const appDir = { x: 0, y: 1, z: 0 };
    const threeDir = appToThreeDirection(appDir);
    vecEq(threeDir, { x: 0, y: 0, z: -1 });
  });
});