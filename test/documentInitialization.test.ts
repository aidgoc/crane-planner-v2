import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { MeasurementState } from "../src/viewport/measurement";

const viewportMock = vi.hoisted(() => ({
    shouldFail: false,
    failAfterBeforeUnloadRegistration: false,
    throwOnDestroy: false,
    onError: null as ((error: Error) => void) | null,
    lastDestroy: vi.fn(),
}));

vi.mock("../src/viewport/Viewport", () => ({
    Viewport: class {
        private readonly destroyMock = vi.fn();
        private mode: "3d" | "plan" = "3d";
        private measurement: MeasurementState = { status: "idle" };
        private readonly measurementListeners = new Set<(state: MeasurementState) => void>();
        private readonly modeListeners = new Set<(mode: "3d" | "plan") => void>();

        constructor({ container, onError }: { container: HTMLElement; onError?: (error: Error) => void }) {
            viewportMock.lastDestroy = this.destroyMock;
            viewportMock.onError = onError ?? null;
            if (viewportMock.shouldFail) {
                throw new Error("Viewport initialization failed");
            }
            container.dataset.viewportInitialized = "true";
        }

        getViewMode() {
            return this.mode;
        }

        setViewMode(mode: "3d" | "plan") {
            this.mode = mode;
            for (const listener of [...this.modeListeners]) listener(mode);
        }

        getMeasurement() {
            return this.measurement;
        }

        beginMeasurement() {
            return false;
        }

        clearMeasurement() {
            this.measurement = { status: "idle" };
            for (const listener of [...this.measurementListeners]) listener(this.measurement);
        }

        addObject() {}

        removeObject() {}

        frameBounds() {}

        onMeasurementChange(listener: (state: MeasurementState) => void) {
            this.measurementListeners.add(listener);
            return () => { this.measurementListeners.delete(listener); };
        }

        onViewModeChange(listener: (mode: "3d" | "plan") => void) {
            this.modeListeners.add(listener);
            return () => { this.modeListeners.delete(listener); };
        }

        destroy() {
            this.destroyMock();
            if (viewportMock.throwOnDestroy) {
                throw new Error("Viewport cleanup failed");
            }
        }
    },
}));

const initialDocument = new DOMParser().parseFromString(
    readFileSync("index.html", "utf8"),
    "text/html",
);
const beforeUnloadListeners: EventListener[] = [];
const addWindowEventListener = window.addEventListener;
const removeWindowEventListener = window.removeEventListener;
const initialViewportDescriptor = Object.getOwnPropertyDescriptor(window, "__VIEWPORT__");

function loadInitialDocument(): void {
    document.head.innerHTML = initialDocument.head.innerHTML;
    const bodyNodes = Array.from(initialDocument.body.childNodes)
        .filter((node) => node.nodeName !== "SCRIPT")
        .map((node) => document.importNode(node, true));
    document.body.replaceChildren(...bodyNodes);
}

describe("document-to-shell initialization", () => {
    beforeEach(() => {
        vi.spyOn(window, "addEventListener").mockImplementation((type, listener, options) => {
            if (type === "beforeunload" && typeof listener === "function") {
                beforeUnloadListeners.push(listener as EventListener);
                addWindowEventListener.call(window, type, listener, options);
                if (viewportMock.failAfterBeforeUnloadRegistration) {
                    throw new Error("beforeunload registration failed");
                }
                return;
            }
            addWindowEventListener.call(window, type, listener, options);
        });
        vi.spyOn(window, "removeEventListener").mockImplementation((type, listener, options) => {
            removeWindowEventListener.call(window, type, listener, options);
        });
        vi.resetModules();
        viewportMock.shouldFail = false;
        viewportMock.failAfterBeforeUnloadRegistration = false;
        viewportMock.throwOnDestroy = false;
        viewportMock.onError = null;
        viewportMock.lastDestroy.mockClear();
        Reflect.deleteProperty(window, "__VIEWPORT__");
        loadInitialDocument();
    });

    afterEach(() => {
        for (const listener of beforeUnloadListeners) {
            window.removeEventListener("beforeunload", listener);
        }
        beforeUnloadListeners.length = 0;
        Reflect.deleteProperty(window, "__VIEWPORT__");
        if (initialViewportDescriptor) {
            Object.defineProperty(window, "__VIEWPORT__", initialViewportDescriptor);
        }
        vi.restoreAllMocks();
    });

    test("starts with an empty app mount and initializes one shell-owned viewport", async () => {
        expect(initialDocument.title).toBe("DGOC Crane Planner v2");
        expect(initialDocument.querySelector('meta[name="viewport"]')).not.toBeNull();
        expect(initialDocument.querySelector('script[type="module"][src="/src/main.ts"]')).not.toBeNull();

        const app = document.getElementById("app");
        expect(app).not.toBeNull();
        expect(app?.innerHTML).toBe("");

        const viewportStatus = document.getElementById("viewport-status");
        expect(viewportStatus).toBeNull();

        await import("../src/main");

        expect(document.querySelectorAll("#viewport-container")).toHaveLength(1);
        const viewportContainer = document.getElementById("viewport-container");
        expect(viewportContainer?.closest(".workspace > .viewport")).not.toBeNull();
        expect(viewportContainer?.dataset.viewportInitialized).toBe("true");

        const workspace = viewportContainer?.closest(".workspace");
        const centralViewport = viewportContainer?.closest(".workspace > .viewport");
        expect(workspace?.children.item(1)).toBe(centralViewport);

        expect(document.getElementById("viewport-status")?.textContent).toBe("Viewport ready");
        expect(document.getElementById("viewport-controls-status")?.textContent).toBe(
            "Orbit, pan and zoom available",
        );
        expect(document.getElementById("header-project-name")?.textContent).toBe(
            "DGOC low-rise sample site (synthetic)",
        );
        expect(document.querySelector<HTMLInputElement>("#mast-x")?.value).toBe("40");
        expect(document.querySelector<HTMLInputElement>("#load-t")?.value).toBe("2");
        expect(document.querySelector('[data-status="REVIEW"] .check-title')?.textContent).toBe(
            "Height clearance",
        );
        expect(window.__VIEWPORT__).toBeDefined();
        expect(beforeUnloadListeners).toHaveLength(1);
        expect(document.body.textContent?.split("Planning aid, not a certified lift plan.")).toHaveLength(3);
    });

    test("updates the footer status when the viewport reports a runtime error", async () => {
        await import("../src/main");

        viewportMock.onError?.(new Error("WebGL context lost"));

        expect(document.getElementById("viewport-status")?.textContent).toBe(
            "Viewport error: WebGL context lost",
        );
        expect(document.getElementById("viewport-controls-status")?.textContent).toBe(
            "Viewport unavailable",
        );
        expect(document.getElementById("viewport-status")?.textContent).not.toContain("B1");
    });

    test("does not claim the viewport is active when initialization fails", async () => {
        viewportMock.shouldFail = true;

        await import("../src/main");

        expect(document.getElementById("viewport-status")?.textContent).toBe(
            "Viewport failed to initialize: Viewport initialization failed",
        );
        expect(document.getElementById("viewport-controls-status")?.textContent).toBe(
            "Viewport unavailable",
        );
        expect(document.body.textContent).not.toContain("B1 viewport");
        expect(document.querySelector(".app-header")).not.toBeNull();
        expect(document.querySelector(".status-bar")).not.toBeNull();
    });

    test("rolls back the viewport when beforeunload registration throws", async () => {
        viewportMock.failAfterBeforeUnloadRegistration = true;
        const removeListener = vi.mocked(window.removeEventListener);

        await import("../src/main");

        expect(viewportMock.lastDestroy).toHaveBeenCalledOnce();
        expect(removeListener).toHaveBeenCalledWith(
            "beforeunload",
            expect.any(Function),
        );
        expect(window.__VIEWPORT__).toBeUndefined();
        expect(document.getElementById("viewport-status")?.textContent).toBe(
            "Viewport failed to initialize: beforeunload registration failed",
        );
        expect(document.getElementById("viewport-controls-status")?.textContent).toBe(
            "Viewport unavailable",
        );

        window.dispatchEvent(new Event("beforeunload"));
        expect(viewportMock.lastDestroy).toHaveBeenCalledOnce();
    });

    test("removes the beforeunload handler and rolls back a failed global assignment", async () => {
        let assignedViewport: unknown;
        Object.defineProperty(window, "__VIEWPORT__", {
            configurable: true,
            get: () => assignedViewport,
            set: (value: unknown) => {
                assignedViewport = value;
                if (value !== undefined) {
                    throw new Error("global viewport assignment failed");
                }
            },
        });
        const removeListener = vi.mocked(window.removeEventListener);

        await import("../src/main");

        expect(viewportMock.lastDestroy).toHaveBeenCalledOnce();
        expect(removeListener).toHaveBeenCalledWith(
            "beforeunload",
            expect.any(Function),
        );
        expect(Object.prototype.hasOwnProperty.call(window, "__VIEWPORT__")).toBe(true);
        expect(window.__VIEWPORT__).toBeUndefined();
        expect(document.getElementById("viewport-status")?.textContent).toBe(
            "Viewport failed to initialize: global viewport assignment failed",
        );
        expect(document.getElementById("viewport-controls-status")?.textContent).toBe(
            "Viewport unavailable",
        );

        window.dispatchEvent(new Event("beforeunload"));
        expect(viewportMock.lastDestroy).toHaveBeenCalledOnce();
    });

    test("does not clear a different viewport reference during rollback", async () => {
        const otherViewport = {};
        Object.defineProperty(window, "__VIEWPORT__", {
            configurable: true,
            get: () => otherViewport,
            set: () => {
                throw new Error("global viewport assignment failed");
            },
        });

        await import("../src/main");

        expect(viewportMock.lastDestroy).toHaveBeenCalledOnce();
        expect(window.__VIEWPORT__).toBe(otherViewport);
        expect(document.getElementById("viewport-status")?.textContent).toBe(
            "Viewport failed to initialize: global viewport assignment failed",
        );
    });

    test("preserves the initialization error when viewport cleanup also throws", async () => {
        viewportMock.failAfterBeforeUnloadRegistration = true;
        viewportMock.throwOnDestroy = true;
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

        await import("../src/main");

        expect(viewportMock.lastDestroy).toHaveBeenCalledOnce();
        expect(document.getElementById("viewport-status")?.textContent).toBe(
            "Viewport failed to initialize: beforeunload registration failed",
        );
        expect(consoleError).toHaveBeenCalledWith(
            "Viewport initialization rollback failed:",
            new Error("Viewport cleanup failed"),
        );
    });

    test("destroys the viewport when the document unloads", async () => {
        await import("../src/main");

        window.dispatchEvent(new Event("beforeunload"));

        expect(viewportMock.lastDestroy).toHaveBeenCalledOnce();
        expect(document.getElementById("viewport-status")?.textContent).toBe("Viewport ready");
    });
});
