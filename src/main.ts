export const PLANNING_DISCLAIMER = "Planning aid, not a certified lift plan.";

function renderScaffoldShell(): void {
    const root = document.getElementById("app");
    if (!root) return;

    root.innerHTML = `
      <main style="font-family: system-ui, sans-serif; max-width: 720px; margin: 24px auto; padding: 16px;">
        <div style="background: #fff3cd; border: 1px solid #ffe69c; padding: 10px 14px; font-weight: 700; margin-bottom: 16px;">
          ${PLANNING_DISCLAIMER}
        </div>
        <h1>DGOC Crane Planner v2</h1>
        <p>Base project scaffold ready (TypeScript, Vite, Vitest, Three.js, dxf-parser).</p>
      </main>
    `;
}

renderScaffoldShell();
