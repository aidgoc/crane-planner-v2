import type { SiteScene } from "../scene/sceneModel";
import { validateSiteScene as assertValidSiteScene } from "../scene/siteSceneValidator";

export type SiteScenePersistenceResult<T> =
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly error: string };

/**
 * Validates an untrusted value against the canonical B2 `SiteScene` contract
 * (shared with B3 persistence in `src/scene/siteSceneValidator.ts`).
 */
export function validateSiteScene(data: unknown): SiteScenePersistenceResult<SiteScene> {
    try {
        assertValidSiteScene(data);
        return {
            ok: true,
            value: structuredClone(data) as SiteScene,
        };
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { ok: false, error: message };
    }
}

/**
 * Serializes a validated `SiteScene` into formatted JSON (`S4`).
 */
export function saveSiteSceneJson(scene: SiteScene): string {
    const validated = validateSiteScene(scene);
    if (!validated.ok) {
        throw new Error(`Cannot save invalid SiteScene: ${validated.error}`);
    }
    return JSON.stringify(validated.value, null, 2);
}

/**
 * Parses and validates a saved `SiteScene` JSON payload (`S4`).
 */
export function loadSiteSceneJson(jsonText: string): SiteScenePersistenceResult<SiteScene> {
    if (typeof jsonText !== "string" || jsonText.trim().length === 0) {
        return { ok: false, error: "Site project JSON must be a non-empty string." };
    }
    try {
        const parsed: unknown = JSON.parse(jsonText);
        return validateSiteScene(parsed);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { ok: false, error: `Invalid JSON: ${message}` };
    }
}
