export function createProjectPanelMarkup(): string {
    return `
        <section class="planner-section" id="site-section" tabindex="-1" aria-labelledby="site-section-heading">
            <h3 id="site-section-heading">Site</h3>
            <button class="primary-button" type="button" id="load-low-rise">Load low-rise sample</button>
            <button class="primary-button" type="button" id="load-sample">Load high-rise sample</button>
            <label class="field">Or open a DXF file
                <input id="dxf-file" type="file" accept=".dxf">
            </label>
            <label class="field">DXF units
                <select id="dxf-units">
                    <option value="">From file</option>
                    <option value="mm">Millimetres</option>
                    <option value="cm">Centimetres</option>
                    <option value="m">Metres</option>
                    <option value="ft">Feet</option>
                    <option value="in">Inches</option>
                </select>
            </label>
            <p class="planner-error" id="site-error" role="alert" hidden></p>
            <div class="site-details" id="site-details"></div>
        </section>`;
}

export function createPropertiesPanelMarkup(): string {
    return `
        <section class="planner-section" id="crane-section" tabindex="-1" aria-labelledby="crane-section-heading">
            <h3 id="crane-section-heading">Crane and lift</h3>
            <p class="planner-error" id="catalogue-error" role="alert" hidden></p>
            <fieldset id="crane-fields" aria-labelledby="crane-section-heading" disabled>
                <p class="field-note" id="sample-note" hidden>Example values for the synthetic sample site. Not recommendations.</p>
                <label class="field">Crane <select id="crane-select"></select></label>
                <label class="field">Jib length (m) <select id="jib-select" aria-describedby="jib-note"></select></label>
                <p class="field-note" id="jib-note">The starting jib length is INDICATIVE, not a manufacturer recommendation.</p>
                <div class="field-pair">
                    <label class="field">Mast X, east (m) <input id="mast-x" type="number" step="any"></label>
                    <label class="field">Mast Y, north (m) <input id="mast-y" type="number" step="any"></label>
                    <label class="field">Load (t) <input id="load-t" type="number" min="0" step="any"></label>
                    <label class="field">Hook radius (m) <input id="radius-m" type="number" min="0" step="any"></label>
                </div>
                <label class="field">Wind (km/h, optional) <input id="wind-kmh" type="number" min="0" step="any"></label>
                <label class="field" id="clearance-field" hidden>Power-line clearance (m), INDICATIVE
                    <input id="clearance-m" type="number" min="0" step="any">
                </label>
            </fieldset>
        </section>
        <section class="planner-section" id="planning-section" tabindex="-1" aria-labelledby="planning-section-heading">
            <h3 id="planning-section-heading">Results</h3>
            <p class="field-note" id="result-message" role="status">Load a site to start.</p>
            <div id="results" aria-live="polite"></div>
        </section>`;
}
