# DGOC Crane Planner v2

Tower and mobile crane lift planning in the browser, built from scratch by the DGOC Digital Twin interns.

Planning aid, not a certified lift plan.

- Start here: [BRIEF.md](BRIEF.md). It covers scope, owners, milestones and rules. Demo is Fri 8 Jan 2027.
- `data/` holds the sourced data carried over from `aidgoc/crane-planner@70c5e492`: the sample site, the tower crane catalogue and SOURCES, and the mobile SOURCES. Keep the citations intact.

## Application shell

The B5 shell provides the workspace layout, project explorer, properties panel and a reserved 3D viewport integration point. It does not implement viewport rendering, scene data, project persistence or measurement; those remain with B1-B4. The status bar shows the shared X-East, Y-North, Z-Up coordinate convention, metres, and the planning disclaimer.

Run `npm run dev` to open the shell locally. Validate changes with `npm run typecheck`, `npm test`, `npm run build` and `npm run license:check`.
