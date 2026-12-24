import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const vite = await createServer({
    root: projectRoot,
    configFile: resolve(projectRoot, "vite.config.ts"),
    appType: "custom",
    logLevel: "error",
    optimizeDeps: {
        noDiscovery: true,
        include: [],
    },
    server: {
        middlewareMode: true,
        open: false,
    },
});

try {
    const fixture = await vite.ssrLoadModule("/test/tower/hand-case-fixture.ts");
    const rows = fixture.generateT5HandCaseRows();
    process.stdout.write(`${fixture.formatT5HandCaseTable(rows)}\n`);
} finally {
    await vite.close();
}
