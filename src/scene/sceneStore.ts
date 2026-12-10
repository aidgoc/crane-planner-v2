import { hasSceneObject, type SiteScene } from "./sceneModel";

export interface SceneChangeEvent {
    readonly type: "scene-loaded" | "scene-cleared" | "selection-changed";
    readonly scene: SiteScene | null;
    readonly selectedId: string | null;
}

export type SceneListener = (event: SceneChangeEvent) => void;

export interface SceneStore {
    getScene(): SiteScene | null;
    setScene(scene: SiteScene | null): void;
    getSelectedId(): string | null;
    selectObject(id: string | null): void;
    subscribe(listener: SceneListener): () => void;
}

function deepFreeze<T>(value: T): T {
    if (value === null || typeof value !== "object") {
        return value;
    }
    if (!Object.isFrozen(value)) {
        Object.freeze(value);
    }
    for (const prop of Object.values(value as Record<string, unknown>)) {
        deepFreeze(prop);
    }
    return value;
}

function cloneAndFreezeScene(scene: SiteScene | null): SiteScene | null {
    if (scene === null) return null;
    return deepFreeze(structuredClone(scene));
}

export function createSceneStore(initialScene: SiteScene | null = null): SceneStore {
    let currentScene: SiteScene | null = cloneAndFreezeScene(initialScene);
    let selectedId: string | null = null;
    const listeners = new Set<SceneListener>();

    const notify = (type: SceneChangeEvent["type"]): void => {
        const event: SceneChangeEvent = Object.freeze({
            type,
            scene: currentScene,
            selectedId,
        });
        for (const listener of [...listeners]) {
            listener(event);
        }
    };

    return {
        getScene: () => currentScene,

        setScene: (scene: SiteScene | null) => {
            currentScene = cloneAndFreezeScene(scene);
            if (selectedId !== null && !hasSceneObject(currentScene, selectedId)) {
                selectedId = null;
            }
            notify(currentScene === null ? "scene-cleared" : "scene-loaded");
        },

        getSelectedId: () => selectedId,

        selectObject: (id: string | null) => {
            if (id !== null && !hasSceneObject(currentScene, id)) {
                throw new RangeError(`Cannot select unknown scene object id: "${id}".`);
            }
            if (selectedId === id) return;
            selectedId = id;
            notify("selection-changed");
        },

        subscribe: (listener: SceneListener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
    };
}
