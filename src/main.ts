import { Viewport } from "./viewport/Viewport";
import { createAppShellMarkup } from "./app/app-shell";
import { createPlannerController } from "./app/plannerController";
import sampleDxf from "../data/sample-site/sample-site.dxf?raw";
import "./app/styles.css";

const root = document.getElementById("app");

if (!root) {
    throw new Error("App root not found");
}

root.innerHTML = createAppShellMarkup();

const container = document.getElementById("viewport-container");
if (!container) {
    throw new Error("Viewport container not found");
}

const viewportStatus = document.getElementById("viewport-status");
const viewportControlsStatus = document.getElementById("viewport-controls-status");
if (!viewportStatus || !viewportControlsStatus) {
    throw new Error("Viewport status elements not found");
}

const viewportState: { error: Error | null } = { error: null };
let viewport: Viewport | null = null;
let destroyViewport: (() => void) | null = null;
let beforeUnloadHandler: (() => void) | null = null;
let beforeUnloadRegistrationAttempted = false;
let viewportAssignmentAttempted = false;
let previousViewportDescriptor: PropertyDescriptor | undefined;
let previousViewportValue: Viewport | undefined;

try {
    viewport = new Viewport({
        container,
        onError: (error) => {
            viewportState.error = error;
            viewportStatus.textContent = `B1 viewport error: ${error.message || "Unknown error"}`;
            viewportControlsStatus.textContent = "Viewport unavailable";
            console.error("Viewport error:", error);
        },
    });

    let viewportDestroyed = false;
    destroyViewport = () => {
        if (viewportDestroyed || !viewport) {
            return;
        }

        viewportDestroyed = true;
        viewport.destroy();
    };

    beforeUnloadHandler = destroyViewport;
    beforeUnloadRegistrationAttempted = true;
    window.addEventListener("beforeunload", beforeUnloadHandler);

    previousViewportDescriptor = Object.getOwnPropertyDescriptor(window, "__VIEWPORT__");
    previousViewportValue = window.__VIEWPORT__;
    viewportAssignmentAttempted = true;
    window.__VIEWPORT__ = viewport;

    if (viewportState.error) {
        viewportStatus.textContent = `B1 viewport error: ${viewportState.error.message || "Unknown error"}`;
        viewportControlsStatus.textContent = "Viewport unavailable";
    } else {
        viewportStatus.textContent = "B1 viewport active";
        viewportControlsStatus.textContent = "B1 viewport controls active";

        console.log("Crane Planner v2 - B1 Viewport initialized");
        console.log("Viewport controls:");
        console.log("  - Orbit: Left mouse drag");
        console.log("  - Pan: Right mouse drag / Shift + Left drag");
        console.log("  - Zoom: Mouse wheel / Pinch");
    }
} catch (error) {
    const rollback = (action: () => void): void => {
        try {
            action();
        } catch (cleanupError) {
            console.error("Viewport initialization rollback failed:", cleanupError);
        }
    };

    if (beforeUnloadRegistrationAttempted && beforeUnloadHandler) {
        const handler = beforeUnloadHandler;
        beforeUnloadRegistrationAttempted = false;
        rollback(() => window.removeEventListener("beforeunload", handler));
    }

    if (viewportAssignmentAttempted && viewport) {
        rollback(() => {
            if (window.__VIEWPORT__ !== viewport) {
                return;
            }

            if (previousViewportDescriptor) {
                Object.defineProperty(window, "__VIEWPORT__", previousViewportDescriptor);
                if (previousViewportDescriptor.set) {
                    window.__VIEWPORT__ = previousViewportValue;
                }
            } else if (!Reflect.deleteProperty(window, "__VIEWPORT__")) {
                throw new Error("Unable to clear the failed viewport reference");
            }
        });
    }

    if (destroyViewport) {
        rollback(destroyViewport);
    }

    const message = error instanceof Error ? error.message : String(error);
    viewportStatus.textContent = `B1 viewport failed to initialize: ${message || "Unknown error"}`;
    viewportControlsStatus.textContent = "Viewport unavailable";
    console.error("Viewport initialization failed:", error);
}

if (viewport && !viewportState.error) {
    try {
        createPlannerController({ root, viewport, sampleDxf });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const status = document.createElement("p");
        status.setAttribute("role", "alert");
        status.textContent = `Planner unavailable: ${message}`;
        root.querySelector("#project-panel-content")?.append(status);
    }
}

declare global {
    interface Window {
        __VIEWPORT__?: Viewport;
    }
}
