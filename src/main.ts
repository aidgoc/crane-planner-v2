import { createAppShellMarkup } from "./app/app-shell";
import "./app/styles.css";

const root = document.getElementById("app");

if (root) {
    root.innerHTML = createAppShellMarkup();
}
import { Viewport } from './viewport/Viewport';

export const PLANNING_DISCLAIMER = "Planning aid, not a certified lift plan.";

const container = document.getElementById('viewport-container');
if (!container) {
  throw new Error('Viewport container not found');
}

const viewport = new Viewport({
  container,
  onError: (error) => {
    console.error('Viewport error:', error);
  },
});

console.log('Crane Planner v2 - B1 Viewport initialized');
console.log('Viewport controls:');
console.log('  - Orbit: Left mouse drag');
console.log('  - Pan: Right mouse drag / Shift + Left drag');
console.log('  - Zoom: Mouse wheel / Pinch');

window.addEventListener('beforeunload', () => {
  viewport.destroy();
});

declare global {
  interface Window {
    __VIEWPORT__: Viewport;
  }
}
window.__VIEWPORT__ = viewport;
