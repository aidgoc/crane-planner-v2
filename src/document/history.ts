/**
 * B3: Undo / Redo history manager and undoable SceneStore wrapper.
 *
 * Stores deep-cloned, frozen snapshots so external mutations cannot corrupt
 * undo/redo history. Clones inputs before mutating stacks, skips no-op commits,
 * distinguishes empty-stack calls from null-state restorations via structured
 * results, and supports batched transactions for drag/continuous edits.
 *
 * No code is copied from earlier cycles, Chili3D, or any external CAD base.
 */

import type { SiteScene } from "../scene/sceneModel";
import { createSceneStore, type SceneListener, type SceneStore } from "../scene/sceneStore";
import { cloneAndFreeze, deepEqual } from "./utils";

export interface UndoHistoryOptions {
    /** Maximum number of past states retained on the undo stack (>= 1). Defaults to 100. */
    readonly maxEntries?: number;
}

export interface HistoryStepResult<T> {
    /** True when an undo/redo step was actually applied; false when the stack was empty. */
    readonly applied: boolean;
    /** Current state after the operation. */
    readonly state: T;
}

export interface SceneHistoryStepResult {
    /** True when an undo/redo step was actually applied; false when the stack was empty. */
    readonly applied: boolean;
    /** Current scene after the operation (may be null when restoring a null baseline). */
    readonly scene: SiteScene | null;
}

export interface UndoHistory<T> {
    getCurrent(): T;
    canUndo(): boolean;
    canRedo(): boolean;
    getUndoCount(): number;
    getRedoCount(): number;
    /**
     * Records a new state, cloning before mutating stacks and skipping no-op updates.
     * Inside an active transaction, updates `current` without pushing intermediate steps.
     */
    commit(nextState: T): T;
    /** Restores the most recent previous state, or returns `{ applied: false, state: current }`. */
    undo(): HistoryStepResult<T>;
    /** Re-applies the most recently undone state, or returns `{ applied: false, state: current }`. */
    redo(): HistoryStepResult<T>;
    /** Groups multiple commits inside `fn` into at most one undo entry; rolls back on throw. */
    runTransaction<R>(fn: () => R): R;
    /** Clears both undo and redo stacks and sets a new baseline state. */
    reset(state: T): T;
}

export interface UndoableSceneStore extends SceneStore {
    canUndo(): boolean;
    canRedo(): boolean;
    getUndoCount(): number;
    getRedoCount(): number;
    undo(): SceneHistoryStepResult;
    redo(): SceneHistoryStepResult;
    /** Groups continuous edits (e.g. vertex drags) into a single undo entry; rolls back on throw. */
    runTransaction<R>(fn: () => R): R;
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
    let transactionDepth = 0;
    let transactionBaseline: T | undefined;

    const pushHistoryEntry = (previous: T, nextSnapshot: T): void => {
        if (deepEqual(previous, nextSnapshot)) {
            current = previous;
            return;
        }
        undoStack.push(previous);
        if (undoStack.length > maxEntries) {
            undoStack = undoStack.slice(undoStack.length - maxEntries);
        }
        redoStack = [];
        current = nextSnapshot;
    };

    return {
        getCurrent: () => current,
        canUndo: () => undoStack.length > 0,
        canRedo: () => redoStack.length > 0,
        getUndoCount: () => undoStack.length,
        getRedoCount: () => redoStack.length,

        commit: (nextState: T) => {
            // Clone first so non-cloneable inputs never corrupt undo or redo stacks.
            const snapshot = cloneAndFreeze(nextState);
            if (deepEqual(current, snapshot)) {
                return current;
            }
            if (transactionDepth > 0) {
                current = snapshot;
                return current;
            }
            pushHistoryEntry(current, snapshot);
            return current;
        },

        undo: () => {
            if (transactionDepth > 0) {
                throw new RangeError("Cannot undo while a transaction is active.");
            }
            const previous = undoStack.pop();
            if (previous === undefined) {
                return { applied: false, state: current };
            }
            redoStack.push(current);
            current = previous;
            return { applied: true, state: current };
        },

        redo: () => {
            if (transactionDepth > 0) {
                throw new RangeError("Cannot redo while a transaction is active.");
            }
            const next = redoStack.pop();
            if (next === undefined) {
                return { applied: false, state: current };
            }
            undoStack.push(current);
            current = next;
            return { applied: true, state: current };
        },

        runTransaction: <R>(fn: () => R): R => {
            if (typeof fn !== "function") {
                throw new RangeError("runTransaction callback must be a function.");
            }
            if (fn.constructor?.name === "AsyncFunction") {
                throw new RangeError("runTransaction callback must be synchronous.");
            }
            const isOutermost = transactionDepth === 0;
            if (isOutermost) {
                transactionBaseline = current;
            }
            transactionDepth += 1;
            try {
                const result = fn();
                if (
                    result !== null &&
                    (typeof result === "object" || typeof result === "function") &&
                    typeof (result as { then?: unknown }).then === "function"
                ) {
                    throw new RangeError(
                        "runTransaction callback must be synchronous and must not return a Promise.",
                    );
                }
                if (isOutermost && transactionBaseline !== undefined) {
                    pushHistoryEntry(transactionBaseline, current);
                }
                return result;
            } catch (error) {
                if (isOutermost && transactionBaseline !== undefined) {
                    current = transactionBaseline;
                }
                throw error;
            } finally {
                transactionDepth -= 1;
                if (isOutermost) {
                    transactionBaseline = undefined;
                }
            }
        },

        reset: (state: T) => {
            if (transactionDepth > 0) {
                throw new RangeError("Cannot reset undo history while a transaction is active.");
            }
            const snapshot = cloneAndFreeze(state);
            undoStack = [];
            redoStack = [];
            transactionDepth = 0;
            transactionBaseline = undefined;
            current = snapshot;
            return current;
        },
    };
}

/**
 * Creates a SceneStore-compatible store with built-in undo/redo history for scene edits.
 *
 * All `SceneStore` methods (`getScene`, `setScene`, `getSelectedId`, `selectObject`, `subscribe`)
 * behave identically to B2's `createSceneStore`, with `setScene` recording undo snapshots before
 * notifying subscribers so a throwing listener never leaves an un-undoable state change.
 */
export function createUndoableSceneStore(
    initialScene: SiteScene | null = null,
    options?: UndoHistoryOptions,
): UndoableSceneStore {
    const baseStore = createSceneStore(initialScene);
    const history = createUndoHistory<SiteScene | null>(baseStore.getScene(), options);
    let sceneTransactionDepth = 0;
    let sceneTransactionBaseline: SiteScene | null = null;

    return {
        getScene: () => baseStore.getScene(),

        setScene: (scene: SiteScene | null) => {
            const snapshot = cloneAndFreeze(scene);
            if (deepEqual(baseStore.getScene(), snapshot)) {
                return;
            }
            // Record commit before notifying listeners so a throwing subscriber leaves undo intact.
            history.commit(snapshot);
            baseStore.setScene(snapshot);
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
            const step = history.undo();
            if (!step.applied) {
                return { applied: false, scene: baseStore.getScene() };
            }
            baseStore.setScene(step.state);
            return { applied: true, scene: baseStore.getScene() };
        },

        redo: () => {
            const step = history.redo();
            if (!step.applied) {
                return { applied: false, scene: baseStore.getScene() };
            }
            baseStore.setScene(step.state);
            return { applied: true, scene: baseStore.getScene() };
        },

        runTransaction: <R>(fn: () => R): R => {
            const isOutermost = sceneTransactionDepth === 0;
            if (isOutermost) {
                sceneTransactionBaseline = baseStore.getScene();
            }
            sceneTransactionDepth += 1;
            try {
                return history.runTransaction(fn);
            } catch (error) {
                if (isOutermost && !deepEqual(baseStore.getScene(), sceneTransactionBaseline)) {
                    try {
                        baseStore.setScene(sceneTransactionBaseline);
                    } catch {
                        // Ignore secondary listener errors during rollback so the original error propagates.
                    }
                }
                throw error;
            } finally {
                sceneTransactionDepth -= 1;
                if (isOutermost) {
                    sceneTransactionBaseline = null;
                }
            }
        },

        resetHistory: (scene?: SiteScene | null) => {
            if (scene !== undefined) {
                const snapshot = cloneAndFreeze(scene);
                history.reset(snapshot);
                baseStore.setScene(snapshot);
                return;
            }
            history.reset(baseStore.getScene());
        },
    };
}
