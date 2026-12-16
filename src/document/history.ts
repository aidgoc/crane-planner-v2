/**
 * B3: Undo / Redo history manager and undoable SceneStore wrapper.
 *
 * Stores deep-cloned, frozen snapshots so external mutations cannot corrupt
 * undo/redo history. Supports S6 (edit + undo) without altering the existing
 * B2 `SceneStore` contract.
 *
 * No code is copied from earlier cycles, Chili3D, or any external CAD base.
 */

import type { SiteScene } from "../scene/sceneModel";
import { createSceneStore, type SceneListener, type SceneStore } from "../scene/sceneStore";
import { cloneAndFreeze } from "./utils";

export interface UndoHistoryOptions {
    /** Maximum number of past states retained on the undo stack (>= 1). Defaults to 100. */
    readonly maxEntries?: number;
}

export interface UndoHistory<T> {
    getCurrent(): T;
    canUndo(): boolean;
    canRedo(): boolean;
    getUndoCount(): number;
    getRedoCount(): number;
    /** Records a new current state, pushing the previous state onto the undo stack and clearing redo. */
    commit(nextState: T): T;
    /** Restores the most recent previous state, or returns null if at the beginning of history. */
    undo(): T | null;
    /** Re-applies the most recently undone state, or returns null if redo stack is empty. */
    redo(): T | null;
    /** Clears both undo and redo stacks and sets a new baseline state. */
    reset(state: T): T;
}

export interface UndoableSceneStore extends SceneStore {
    canUndo(): boolean;
    canRedo(): boolean;
    getUndoCount(): number;
    getRedoCount(): number;
    undo(): SiteScene | null;
    redo(): SiteScene | null;
    resetHistory(scene?: SiteScene | null): void;
}

const DEFAULT_MAX_HISTORY = 100;

function resolveMaxEntries(maxEntries?: number): number {
    const limit = maxEntries ?? DEFAULT_MAX_HISTORY;
    if (!Number.isInteger(limit) || limit < 1) {
        throw new RangeError("maxEntries must be an integer >= 1.");
    }
    return limit;
}

/**
 * Creates a generic immutable undo/redo state history manager.
 */
export function createUndoHistory<T>(
    initialState: T,
    options?: UndoHistoryOptions,
): UndoHistory<T> {
    const maxEntries = resolveMaxEntries(options?.maxEntries);
    let current = cloneAndFreeze(initialState);
    let undoStack: T[] = [];
    let redoStack: T[] = [];

    return {
        getCurrent: () => current,
        canUndo: () => undoStack.length > 0,
        canRedo: () => redoStack.length > 0,
        getUndoCount: () => undoStack.length,
        getRedoCount: () => redoStack.length,

        commit: (nextState: T) => {
            undoStack.push(current);
            if (undoStack.length > maxEntries) {
                undoStack = undoStack.slice(undoStack.length - maxEntries);
            }
            redoStack = [];
            current = cloneAndFreeze(nextState);
            return current;
        },

        undo: () => {
            const previous = undoStack.pop();
            if (previous === undefined) {
                return null;
            }
            redoStack.push(current);
            current = previous;
            return current;
        },

        redo: () => {
            const next = redoStack.pop();
            if (next === undefined) {
                return null;
            }
            undoStack.push(current);
            current = next;
            return current;
        },

        reset: (state: T) => {
            undoStack = [];
            redoStack = [];
            current = cloneAndFreeze(state);
            return current;
        },
    };
}

/**
 * Creates a SceneStore-compatible store with built-in undo/redo history for scene edits.
 *
 * All `SceneStore` methods (`getScene`, `setScene`, `getSelectedId`, `selectObject`, `subscribe`)
 * behave identically to B2's `createSceneStore`, with `setScene` recording undo snapshots.
 */
export function createUndoableSceneStore(
    initialScene: SiteScene | null = null,
    options?: UndoHistoryOptions,
): UndoableSceneStore {
    const baseStore = createSceneStore(initialScene);
    const history = createUndoHistory<SiteScene | null>(baseStore.getScene(), options);

    return {
        getScene: () => baseStore.getScene(),

        setScene: (scene: SiteScene | null) => {
            baseStore.setScene(scene);
            history.commit(baseStore.getScene());
        },

        getSelectedId: () => baseStore.getSelectedId(),

        selectObject: (id: string | null) => {
            baseStore.selectObject(id);
        },

        subscribe: (listener: SceneListener) => baseStore.subscribe(listener),

        canUndo: () => history.canUndo(),
        canRedo: () => history.canRedo(),
        getUndoCount: () => history.getUndoCount(),
        getRedoCount: () => history.getRedoCount(),

        undo: () => {
            if (!history.canUndo()) {
                return null;
            }
            const restored = history.undo();
            baseStore.setScene(restored);
            return baseStore.getScene();
        },

        redo: () => {
            if (!history.canRedo()) {
                return null;
            }
            const restored = history.redo();
            baseStore.setScene(restored);
            return baseStore.getScene();
        },

        resetHistory: (scene?: SiteScene | null) => {
            if (scene !== undefined) {
                baseStore.setScene(scene);
            }
            history.reset(baseStore.getScene());
        },
    };
}
