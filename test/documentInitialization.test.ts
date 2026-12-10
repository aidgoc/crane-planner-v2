import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const viewportMock = vi.hoisted(() => ({
    shouldFail: false,
    onError: null as ((error: Error) => void) | null,
    lastDestroy: vi.fn(),
}));

vi.mock("../src/viewport/Viewport", () => ({
    Viewport: class {
        private readonly destroyMock = vi.fn();

        constructor({ container, onError }: { container: HTMLElement; onError?: (error: Error) => void }) {
            viewportMock.lastDestroy = this.destroyMock;
            viewportMock.onError = onError ?? null;
            if (viewportMock.shouldFail) {
                throw new Error("Viewport initialization failed");
            }
            container.dataset.viewportInitialized = "true";
        }

        destroy() {
            this.destroyMock();
        }
    },
}));

const initialDocument = new DOMParser().parseFromString(
    readFileSync("index.html", "utf8"),
    "text/html",
);
const beforeUnloadListeners: EventListener[] = [];
const addWindowEventListener = window.addEventListener;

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
            }
            addWindowEventListener.call(window, type, listener, options);
        });
        vi.resetModules();
        viewportMock.shouldFail = false;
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

        expect(document.getElementById("viewport-status")?.textContent).toBe("B1 viewport active");
        expect(document.getElementById("viewport-controls-status")?.textContent).toBe(
            "B1 viewport controls active",
        );
        expect(document.body.textContent?.split("Planning aid, not a certified lift plan.")).toHaveLength(2);
    });

    test("updates the footer status when the viewport reports a runtime error", async () => {
        await import("../src/main");

        viewportMock.onError?.(new Error("WebGL context lost"));

        expect(document.getElementById("viewport-status")?.textContent).toBe(
            "B1 viewport error: WebGL context lost",
        );
        expect(document.getElementById("viewport-controls-status")?.textContent).toBe(
            "Viewport unavailable",
        );
        expect(document.getElementById("viewport-status")?.textContent).not.toContain(
            "B1 viewport active",
        );
    });

    test("does not claim the viewport is active when initialization fails", async () => {
        viewportMock.shouldFail = true;

        await import("../src/main");

        expect(document.getElementById("viewport-status")?.textContent).toBe(
            "B1 viewport failed to initialize: Viewport initialization failed",
        );
        expect(document.getElementById("viewport-controls-status")?.textContent).toBe(
            "Viewport unavailable",
        );
        expect(document.body.textContent).not.toContain("B1 viewport active");
        expect(document.querySelector(".app-header")).not.toBeNull();
        expect(document.querySelector(".status-bar")).not.toBeNull();
    });

    test("destroys the viewport when the document unloads", async () => {
        await import("../src/main");

        window.dispatchEvent(new Event("beforeunload"));

        expect(viewportMock.lastDestroy).toHaveBeenCalledOnce();
    });
});
