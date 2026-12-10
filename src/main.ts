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

const viewport = new Viewport({
    container,
    onError: (error) => {
        console.error("Viewport error:", error);
    },
});

viewportStatus.textContent = "B1 viewport active";
viewportControlsStatus.textContent = "B1 viewport controls active";

console.log("Crane Planner v2 - B1 Viewport initialized");
console.log("Viewport controls:");
console.log("  - Orbit: Left mouse drag");
console.log("  - Pan: Right mouse drag / Shift + Left drag");
console.log("  - Zoom: Mouse wheel / Pinch");

window.addEventListener("beforeunload", () => {
    viewport.destroy();
});

declare global {
    interface Window {
        __VIEWPORT__: Viewport;
    }
}

window.__VIEWPORT__ = viewport;
