import { describe, it, expect } from 'vitest';
import { appToThree, appToThreeDirection, threeToApp, threeToAppDirection, Vec3 } from '../coordinates';

describe('Coordinate Conversion', () => {
  const approx = (a: number, b: number, eps = 1e-10) => expect(Math.abs(a - b)).toBeLessThan(eps);
  const vecEq = (a: Vec3, b: Vec3) => {
    approx(a.x, b.x);
    approx(a.y, b.y);
    approx(a.z, b.z);
  };

  describe('appToThree (position)', () => {
    it('converts origin correctly', () => {
      const result = appToThree({ x: 0, y: 0, z: 0 });
      vecEq(result, { x: 0, y: 0, z: 0 });
    });

    it('converts positive X (East) correctly', () => {
      const result = appToThree({ x: 10, y: 0, z: 0 });
      vecEq(result, { x: 10, y: 0, z: 0 });
    });

    it('converts positive Y (North) correctly', () => {
      const result = appToThree({ x: 0, y: 10, z: 0 });
      vecEq(result, { x: 0, y: 0, z: -10 });
    });

    it('converts positive Z (Up) correctly', () => {
      const result = appToThree({ x: 0, y: 0, z: 10 });
      vecEq(result, { x: 0, y: 10, z: 0 });
    });

    it('converts non-zero position correctly (hand-verifiable)', () => {
      const result = appToThree({ x: 5, y: 20, z: 30 });
      vecEq(result, { x: 5, y: 30, z: -20 });
    });
  });

  describe('appToThreeDirection (direction vector)', () => {
    it('converts X direction correctly', () => {
      const result = appToThreeDirection({ x: 1, y: 0, z: 0 });
      vecEq(result, { x: 1, y: 0, z: 0 });
    });

    it('converts Y direction correctly', () => {
      const result = appToThreeDirection({ x: 0, y: 1, z: 0 });
      vecEq(result, { x: 0, y: 0, z: -1 });
    });

    it('converts Z direction correctly', () => {
      const result = appToThreeDirection({ x: 0, y: 0, z: 1 });
      vecEq(result, { x: 0, y: 1, z: 0 });
    });

    it('converts arbitrary direction correctly', () => {
      const result = appToThreeDirection({ x: 3, y: 4, z: 5 });
      vecEq(result, { x: 3, y: 5, z: -4 });
    });
  });

  describe('threeToApp (position)', () => {
    it('converts origin correctly', () => {
      const result = threeToApp({ x: 0, y: 0, z: 0 });
      vecEq(result, { x: 0, y: 0, z: 0 });
    });

    it('converts positive X correctly', () => {
      const result = threeToApp({ x: 10, y: 0, z: 0 });
      vecEq(result, { x: 10, y: 0, z: 0 });
    });

    it('converts positive Y (Up) correctly', () => {
      const result = threeToApp({ x: 0, y: 10, z: 0 });
      vecEq(result, { x: 0, y: 0, z: 10 });
    });

    it('converts positive Z (North) correctly', () => {
      const result = threeToApp({ x: 0, y: 0, z: 10 });
      vecEq(result, { x: 0, y: -10, z: 0 });
    });

    it('round-trips with appToThree', () => {
      const original: Vec3 = { x: 7, y: 13, z: 29 };
      const three = appToThree(original);
      const back = threeToApp(three);
      vecEq(back, original);
    });
  });

  describe('threeToAppDirection (direction vector)', () => {
    it('converts X direction correctly', () => {
      const result = threeToAppDirection({ x: 1, y: 0, z: 0 });
      vecEq(result, { x: 1, y: 0, z: 0 });
    });

    it('converts Y direction correctly', () => {
      const result = threeToAppDirection({ x: 0, y: 1, z: 0 });
      vecEq(result, { x: 0, y: 0, z: 1 });
    });

    it('converts Z direction correctly', () => {
      const result = threeToAppDirection({ x: 0, y: 0, z: 1 });
      vecEq(result, { x: 0, y: -1, z: 0 });
    });

    it('round-trips with appToThreeDirection', () => {
      const original: Vec3 = { x: 2, y: 5, z: 7 };
      const three = appToThreeDirection(original);
      const back = threeToAppDirection(three);
      vecEq(back, original);
    });
  });
});