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

export function createSceneStore(initialScene: SiteScene | null = null): SceneStore {
    let currentScene: SiteScene | null = initialScene;
    let selectedId: string | null = null;
    const listeners = new Set<SceneListener>();

    const notify = (type: SceneChangeEvent["type"]): void => {
        const event: SceneChangeEvent = {
            type,
            scene: currentScene,
            selectedId,
        };
        for (const listener of [...listeners]) {
            listener(event);
        }
    };

    return {
        getScene: () => currentScene,

        setScene: (scene: SiteScene | null) => {
            currentScene = scene;
            if (selectedId !== null && !hasSceneObject(currentScene, selectedId)) {
                selectedId = null;
            }
            notify(scene === null ? "scene-cleared" : "scene-loaded");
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
