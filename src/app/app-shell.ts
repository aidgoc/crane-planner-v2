export const PLANNING_DISCLAIMER = "Planning aid, not a certified lift plan.";

export function createAppShellMarkup(): string {
    return `
        <main class="app-shell" aria-label="Crane Planner workspace">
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
                    <span class="project-name">Untitled project</span>
                </div>
                <div class="header-right">
                    <span class="connection-indicator"><span></span> Workspace ready</span>
                    <span class="header-divider" aria-hidden="true"></span>
                    <span class="user-avatar" aria-label="User">D</span>
                </div>
            </header>

            <nav class="ribbon" aria-label="Workspace navigation">
                <div class="ribbon-tabs" aria-label="Workspace sections">
                    <span class="ribbon-tab is-active" aria-current="page">Workspace</span>
                    <span class="ribbon-tab" aria-disabled="true">Site</span>
                    <span class="ribbon-tab" aria-disabled="true">Crane</span>
                    <span class="ribbon-tab" aria-disabled="true">Planning</span>
                </div>
                <div class="ribbon-context"><span class="context-dot"></span> General</div>
            </nav>

            <div class="workspace">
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
                    <div class="explorer-tree">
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
                    <div class="explorer-footer"><span class="small-status-dot"></span> No project data loaded</div>
                </aside>

                <section class="viewport" aria-labelledby="viewport-heading">
                    <div class="viewport-topbar">
                        <div class="viewport-title">
                            <span class="view-icon" aria-hidden="true">
                                <svg viewBox="0 0 20 20"><path d="m10 2 7 4v8l-7 4-7-4V6zm0 0v8m7-4-7 4-7-4m7 4v8" /></svg>
                            </span>
                            <h1 id="viewport-heading">3D Viewport</h1>
                            <span class="view-state">PLACEHOLDER</span>
                        </div>
                        <span class="viewport-tools-label">VIEW TOOLS <span>Not available yet</span></span>
                    </div>
                    <div class="viewport-canvas" aria-label="3D viewport integration placeholder">
                        <div class="viewport-placeholder">
                            <div class="placeholder-illustration" aria-hidden="true">
                                <svg viewBox="0 0 96 80">
                                    <path class="illustration-grid" d="m8 57 40-23 40 23-40 23z" />
                                    <path class="illustration-grid" d="m22 49 40 23m-27-31 40 23M35 41v28m27-35v28M8 57v8l40 23 40-23v-8" />
                                    <path class="illustration-cube" d="m48 9 17 10v19L48 48 31 38V19z" />
                                    <path class="illustration-cube" d="M48 9v20m17-10L48 29 31 19m17 10v19" />
                                    <path class="illustration-accent" d="M48 2v7m-3-4 3-3 3 3" />
                                </svg>
                            </div>
                            <p class="placeholder-kicker">VIEWPORT INTEGRATION POINT</p>
                            <h2>3D view will appear here</h2>
                            <p class="placeholder-description">The viewport is reserved for the B1 integration.<br />No scene or rendering is active in this shell.</p>
                        </div>
                        <div class="viewport-corner-label"><span></span> Awaiting B1 viewport</div>
                    </div>
                    <div class="viewport-footer">
                        <span class="view-footer-item"><span class="footer-marker"></span> No active view</span>
                        <span class="viewport-footer-note">Viewport tools will be available when integrated</span>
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
                    <div class="properties-empty">
                        <span class="properties-empty-icon" aria-hidden="true">
                            <svg viewBox="0 0 24 24"><path d="M5 4.5h14v15H5zM8 8h8m-8 4h8m-8 4h5" /></svg>
                        </span>
                        <h3>Nothing selected</h3>
                        <p>Select an item in the project or viewport to inspect its properties.</p>
                    </div>
                </aside>
            </div>

            <footer class="status-bar" aria-label="Workspace status">
                <div class="status-left">
                    <span class="status-ready"><span></span> Ready</span>
                    <span class="status-separator" aria-hidden="true"></span>
                    <span class="status-disclaimer">${PLANNING_DISCLAIMER}</span>
                </div>
                <div class="status-right">
                    <span class="coordinate-convention">X-East <i></i> Y-North <i></i> Z-Up</span>
                    <span class="status-separator" aria-hidden="true"></span>
                    <span class="units-label">Units: <strong>metres (m)</strong></span>
                </div>
            </footer>
        </main>
    `;
}
