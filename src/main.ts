import { Viewport } from "./viewport/Viewport";
import { createAppShellMarkup } from "./app/app-shell";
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

try {
    const viewport = new Viewport({
        container,
        onError: (error) => {
            viewportState.error = error;
            viewportStatus.textContent = `B1 viewport error: ${error.message || "Unknown error"}`;
            viewportControlsStatus.textContent = "Viewport unavailable";
            console.error("Viewport error:", error);
        },
    });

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

    window.addEventListener("beforeunload", () => {
        viewport.destroy();
    });

    window.__VIEWPORT__ = viewport;
} catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    viewportStatus.textContent = `B1 viewport failed to initialize: ${message || "Unknown error"}`;
    viewportControlsStatus.textContent = "Viewport unavailable";
    console.error("Viewport initialization failed:", error);
}

declare global {
    interface Window {
        __VIEWPORT__?: Viewport;
    }
}
