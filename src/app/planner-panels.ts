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
            <div class="planner-mode-row">
                <h3 id="crane-section-heading">Crane and lift</h3>
                <div class="planner-mode-toggle" role="group" aria-label="Crane planner mode">
                    <button class="planner-mode-button is-active" type="button" data-planner-mode="tower" aria-pressed="true">Tower</button>
                    <button class="planner-mode-button" type="button" data-planner-mode="mobile" aria-pressed="false">Mobile</button>
                </div>
            </div>
            <p class="planner-error" id="catalogue-error" role="alert" hidden></p>
            <fieldset id="crane-fields" aria-labelledby="crane-section-heading" disabled>
                <p class="field-note" id="sample-note" hidden>Example values for the synthetic sample site. Not recommendations. The 5 m height clearance is INDICATIVE. The high-rise height check is expected to FAIL and the low-rise one to need REVIEW; no real catalogue crane can pass this check today because the relevant freestanding heights are not stated.</p>
                <div id="tower-fields">
                    <label class="field">Chart source
                        <select id="chart-source-select">
                            <option value="catalogue">Catalogue crane</option>
                            <option value="user-supplied">User-supplied chart</option>
                        </select>
                    </label>
                    <div id="catalogue-crane-fields">
                        <label class="field">Crane <select id="crane-select"></select></label>
                        <label class="field">Jib length (m) <select id="jib-select" aria-describedby="jib-note"></select></label>
                        <p class="field-note" id="jib-note">The starting jib length is INDICATIVE, not a manufacturer recommendation.</p>
                    </div>
                    <div class="field-pair">
                        <label class="field">Mast X, east (m) <input id="mast-x" type="number" step="any"></label>
                        <label class="field">Mast Y, north (m) <input id="mast-y" type="number" step="any"></label>
                        <button class="primary-button move-crane" id="move-crane" type="button" aria-pressed="false" disabled>Move crane</button>
                    </div>
                    <label class="field">Load to check
                        <select id="load-mode">
                            <option value="payload_only">Payload only</option>
                            <option value="total_suspended">Total suspended load</option>
                        </select>
                    </label>
                    <div class="field-pair">
                        <label class="field">Payload (t) <input id="load-t" type="number" min="0" step="any"></label>
                        <label class="field">Hook radius (m) <input id="radius-m" type="number" min="0" step="any"></label>
                    </div>
                    <div class="field-pair" id="suspended-fields" hidden>
                        <label class="field">Rigging mass (t) <input id="rigging-t" type="number" min="0" step="any"></label>
                        <label class="field">Hook block mass (t) <input id="hook-block-t" type="number" min="0" step="any"></label>
                    </div>
                    <label class="field">Jib direction (degrees, optional; 0 = east, anticlockwise)
                        <input id="slew-deg" type="number" step="any" aria-describedby="slew-note">
                    </label>
                    <p class="field-note" id="slew-note">Turns the drawing only. The checks cover the full circle.</p>
                    <label class="field">Wind (km/h, optional) <input id="wind-kmh" type="number" min="0" step="any"></label>
                    <label class="field" id="clearance-field" hidden>Power-line clearance (m), INDICATIVE
                        <input id="clearance-m" type="number" min="0" step="any">
                    </label>
                    <label class="field">Height clearance above building (m, optional; sample value 5 m is INDICATIVE)
                        <input id="height-clearance-m" type="number" min="0" step="any" aria-describedby="height-clearance-note">
                    </label>
                    <p class="field-note" id="height-clearance-note">The sample value 5 m is INDICATIVE: an illustrative demo assumption, not a manufacturer recommendation or verified site requirement.</p>
                    <label class="field">Tie-in spacing (m, optional, INDICATIVE if supplied)
                        <input id="tie-in-spacing-m" type="number" min="0.1" step="any" aria-describedby="tie-in-spacing-note">
                    </label>
                    <p class="field-note" id="tie-in-spacing-note">Optional INDICATIVE spacing rule for level generation only, not manufacturer tie-in positions or structural design. Leave empty to disable level generation. Software safety limits: 0.1 m minimum spacing and 100 generated levels; these are not engineering limits.</p>
                    <div id="user-supplied-chart-fields" hidden>
                        <label class="field">Crane name <input id="user-crane-name" type="text"></label>
                        <label class="field">Model ID <input id="user-crane-model-id" type="text"></label>
                        <div class="field-pair">
                            <label class="field">Jib length (m) <input id="user-crane-jib-m" type="number" min="0" step="any"></label>
                            <label class="field">Min radius (m) <input id="user-crane-min-radius-m" type="number" min="0" step="any"></label>
                        </div>
                        <label class="field">Load chart (radius m, capacity t)
                            <table id="user-load-chart-table">
                                <thead>
                                    <tr>
                                        <th>Radius (m)</th>
                                        <th>Capacity (t)</th>
                                        <th></th>
                                    </tr>
                                </thead>
                                <tbody id="user-load-chart-rows">
                                </tbody>
                            </table>
                        </label>
                        <div class="field-pair">
                            <button class="primary-button" type="button" id="user-add-chart-row">Add row</button>
                            <button class="primary-button" type="button" id="user-remove-chart-row">Remove last</button>
                        </div>
                        <label class="field">Import CSV <input id="user-csv-import" type="file" accept=".csv"></label>
                        <p class="field-note" id="user-csv-note">CSV must use the header: radiusM,capacityT</p>
                        <p class="planner-error" id="user-chart-error" role="alert" hidden></p>
                    </div>
                </div>
                <div id="mobile-fields" hidden>
                    <p class="field-note">Boom pivot offset 0.8 m and pivot height 2.5 m are INDICATIVE (not manufacturer dimensions).</p>
                    <p class="field-note" id="mobile-boom-radius-note">Boom tube radius is the radius of the boom's round cross-section, used for the clearance check. It is not the working radius of the lift, which comes from the pick and set points.</p>
                    <div class="field-pair">
                        <label class="field">Crane X, east (m) <input id="mobile-x" type="number" step="any"></label>
                        <label class="field">Crane Y, north (m) <input id="mobile-y" type="number" step="any"></label>
                        <label class="field">Boom length (m) <input id="mobile-boom-length" type="number" min="0" step="any"></label>
                        <label class="field">Boom tube radius (m) <input id="mobile-boom-radius" type="number" min="0" step="any" aria-describedby="mobile-boom-radius-note"></label>
                        <label class="field">Elevation (deg) <input id="mobile-elevation" type="number" min="0" max="90" step="any"></label>
                        <label class="field">Slew from +X (deg) <input id="mobile-slew" type="number" step="any"></label>
                    </div>
                    <label class="field">Building clearance (m, optional)
                        <input id="mobile-building-clearance" type="number" min="0" step="any">
                    </label>
                    <label class="field" id="mobile-power-clearance-field" hidden>Power-line clearance (m), INDICATIVE
                        <input id="mobile-power-clearance" type="number" min="0" step="any">
                    </label>
                    <label class="field-checkbox">
                        <input id="mobile-sweep-enabled" type="checkbox">
                        Swing sweep (pick → set)
                    </label>
                    <div class="field-pair" id="mobile-sweep-fields" hidden>
                        <label class="field">Pick slew (deg) <input id="mobile-sweep-start" type="number" step="any"></label>
                        <label class="field">Set slew (deg) <input id="mobile-sweep-end" type="number" step="any"></label>
                        <label class="field">Step (deg, 2–5) <input id="mobile-sweep-step" type="number" min="2" max="5" step="any"></label>
                    </div>
                </div>
            </fieldset>
        </section>
        <section class="planner-section" id="planning-section" tabindex="-1" aria-labelledby="planning-section-heading">
            <h3 id="planning-section-heading">Results</h3>
            <p class="field-note" id="result-message" role="status">Load a site to start.</p>
            <div id="results" aria-live="polite"></div>
            <div id="report-controls" hidden>
                <label class="field">Report prepared by <input id="report-author" type="text" autocomplete="name"></label>
                <button class="primary-button" id="open-report" type="button">Open report</button>
                <p class="planner-error" id="report-error" role="alert" hidden></p>
            </div>
        </section>`;
}
