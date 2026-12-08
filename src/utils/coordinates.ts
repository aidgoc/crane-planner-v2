/**
 * Coordinate conversion utility for B1 viewport.
 *
 * Application world coordinates (B2 convention):
 * - X = East
 * - Y = North
 * - Z = Up
 *
 * Three.js coordinates:
 * - X = East (same)
 * - Y = Up (was Z)
 * - Z = South (was -Y)
 *
 * Transformation: (x, y, z)_app -> (x, z, -y)_three
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Converts a position from application coordinates (X-East, Y-North, Z-Up)
 * to Three.js coordinates (X-East, Y-Up, Z-South).
 *
 * @param pos - Position in application coordinates
 * @returns Position in Three.js coordinates
 */
export function appToThree(pos: Vec3): Vec3 {
  return {
    x: pos.x,
    y: pos.z,
    z: -pos.y,
  };
}

/**
 * Converts a direction vector from application coordinates to Three.js coordinates.
 * Direction vectors are not affected by translation, only rotation.
 *
 * @param dir - Direction in application coordinates
 * @returns Direction in Three.js coordinates
 */
export function appToThreeDirection(dir: Vec3): Vec3 {
  return {
    x: dir.x,
    y: dir.z,
    z: -dir.y,
  };
}

/**
 * Converts a position from Three.js coordinates back to application coordinates.
 *
 * @param pos - Position in Three.js coordinates
 * @returns Position in application coordinates
 */
export function threeToApp(pos: Vec3): Vec3 {
  return {
    x: pos.x,
    y: -pos.z,
    z: pos.y,
  };
}

/**
 * Converts a direction vector from Three.js coordinates to application coordinates.
 *
 * @param dir - Direction in Three.js coordinates
 * @returns Direction in application coordinates
 */
export function threeToAppDirection(dir: Vec3): Vec3 {
  return {
    x: dir.x,
    y: -dir.z,
    z: dir.y,
  };
}