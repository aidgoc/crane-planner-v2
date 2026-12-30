export const PLANNING_DISCLAIMER = "Planning aid, not a certified lift plan.";

export function createAppShellMarkup(): string {
    return `
        <div class="app-shell">
            <header class="app-header">
                <a class="brand" href="#" aria-label="DGOC Crane Planner home">
                    <span class="brand-mark" aria-hidden="true">
                        <svg viewBox="0 0 32 32" focusable="false">
                            <path d="M5 27h22M10 27V8m0 0h17M10 8l5-4m-5 4 5 4m12-4v5m-2 0h4m-2 0v7m-2 0h4m-2 0v4" />
                            <circle cx="25" cy="21" r="2" />
                        </svg>
                    </span>
                    <span class="brand-copy">
                        <span class="brand-name">DGOC <strong>Crane Planner</strong></span>
                        <span class="brand-edition">WORKSPACE <span>V2</span></span>
                    </span>
                </a>
                <div class="header-project">
                    <span class="project-label">CURRENT PROJECT</span>
                    <span class="project-name" id="header-project-name">Untitled project</span>
                </div>
                <div class="header-right">
                    <span class="connection-indicator" aria-label="Connection status: not connected"><span></span> Not connected</span>
                    <span class="header-divider" aria-hidden="true"></span>
                    <span class="user-avatar" aria-label="Profile placeholder">?</span>
                </div>
            </header>

            <nav class="ribbon" aria-label="Workspace navigation">
                <div class="ribbon-tabs" aria-label="Workspace sections">
                    <span class="ribbon-tab is-active" aria-current="page">Workspace</span>
                    <button class="ribbon-tab" type="button" data-scroll-target="site-section">Site</button>
                    <button class="ribbon-tab" type="button" data-scroll-target="crane-section">Crane</button>
                    <button class="ribbon-tab" type="button" data-scroll-target="planning-section">Planning</button>
                </div>
                <div class="ribbon-context"><span class="context-dot"></span> General</div>
            </nav>

            <main class="workspace" aria-label="Primary workspace">
                <aside class="panel project-explorer" aria-labelledby="explorer-heading">
                    <div class="panel-heading">
                        <div>
                            <span class="panel-eyebrow">PROJECT</span>
                            <h2 id="explorer-heading">Project Explorer</h2>
                        </div>
                        <button class="icon-button" type="button" aria-label="Project Explorer options" disabled>
                            <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="4" cy="10" r="1" /><circle cx="10" cy="10" r="1" /><circle cx="16" cy="10" r="1" /></svg>
                        </button>
                    </div>
                    <div class="explorer-tree" id="project-panel-content">
                        <div class="tree-project">
                            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 8 4 4 4-4" /></svg>
                            <span class="tree-folder" aria-hidden="true">
                                <svg viewBox="0 0 20 20"><path d="M2.5 5.5h5l1.5 2h8.5v8h-15z" /></svg>
                            </span>
                            <span class="tree-label">Untitled project</span>
                        </div>
                        <div class="tree-empty">
                            <span class="empty-line"></span>
                            <span>Project items will appear here<br />when a project is connected.</span>
                        </div>
                    </div>
                    <div class="explorer-footer"><span class="small-status-dot"></span> <span id="project-footer-text">No project data loaded</span></div>
                </aside>

                <section class="viewport" aria-labelledby="viewport-heading">
                    <section class="viewport-onboarding" aria-labelledby="onboarding-heading">
                        <div class="onboarding-intro">
                            <h2 id="onboarding-heading">Getting started</h2>
                            <p>Plan crane lifts, check site constraints and review lift capacity before a lift.</p>
                        </div>
                        <ol>
                            <li>Review the ready sample site and its lift-check results.</li>
                            <li>Adjust the crane, radius and lift inputs to explore a lift.</li>
                            <li>Load your own site DXF and review the results and warnings.</li>
                        </ol>
                    </section>
                    <div class="viewport-topbar">
                        <div class="viewport-title">
                            <span class="view-icon" aria-hidden="true">
                                <svg viewBox="0 0 20 20"><path d="m10 2 7 4v8l-7 4-7-4V6zm0 0v8m7-4-7 4-7-4m7 4v8" /></svg>
                            </span>
                            <h1 id="viewport-heading">3D Viewport</h1>
                        </div>
                        <div class="viewport-topbar-actions">
                            <span class="viewport-tools-label">VIEW TOOLS <span id="viewport-interaction-hint">Orbit · pan · zoom</span></span>
                            <div class="view-mode-toggle" role="group" aria-label="View mode">
                                <button class="view-mode-button is-active" type="button" data-view-mode="3d" aria-pressed="true">3D</button>
                                <button class="view-mode-button" type="button" data-view-mode="plan" aria-pressed="false">Plan</button>
                            </div>
                        </div>
                    </div>
                    <div class="viewport-canvas" id="viewport-container"></div>
                    <div class="viewport-measurement" role="group" aria-label="Plan view measurement" data-mode="3d">
                        <div class="measurement-actions">
                            <button class="measurement-button" id="measure-distance" type="button" aria-pressed="false" disabled>Measure</button>
                            <button class="measurement-button measurement-button-secondary" id="measurement-clear" type="button" disabled>Clear</button>
                        </div>
                        <span class="measurement-status" id="measurement-status" role="status" aria-live="polite" data-status="idle">Switch to Plan view to measure a distance.</span>
                    </div>
                    <div class="viewport-footer">
                        <span class="view-footer-item"><span class="footer-marker"></span> <span id="viewport-status" aria-live="polite">Loading viewport</span></span>
                        <span class="viewport-footer-note" id="viewport-controls-status">Loading controls</span>
                    </div>
                </section>

                <aside class="panel properties-panel" aria-labelledby="properties-heading">
                    <div class="panel-heading">
                        <div>
                            <span class="panel-eyebrow">INSPECT</span>
                            <h2 id="properties-heading">Properties</h2>
                        </div>
                        <button class="icon-button" type="button" aria-label="Properties panel options" disabled>
                            <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="4" cy="10" r="1" /><circle cx="10" cy="10" r="1" /><circle cx="16" cy="10" r="1" /></svg>
                        </button>
                    </div>
                    <div class="properties-empty" id="properties-panel-content">
                        <span class="properties-empty-icon" aria-hidden="true">
                            <svg viewBox="0 0 24 24"><path d="M5 4.5h14v15H5zM8 8h8m-8 4h8m-8 4h5" /></svg>
                        </span>
                        <h3>Nothing selected</h3>
                        <p>Select an item in the project or viewport to inspect its properties.</p>
                    </div>
                </aside>
            </main>

            <footer class="status-bar" aria-label="Workspace status">
                <div class="status-left">
                    <span class="status-local"><span></span> Local workspace</span>
                    <span class="status-separator" aria-hidden="true"></span>
                    <span class="status-disclaimer">${PLANNING_DISCLAIMER}</span>
                </div>
                <div class="status-right">
                    <span class="coordinate-convention">X-East <i></i> Y-North <i></i> Z-Up</span>
                    <span class="status-separator" aria-hidden="true"></span>
                    <span class="units-label">Units: <strong>metres (m)</strong></span>
                </div>
            </footer>
        </div>
    `;
}
