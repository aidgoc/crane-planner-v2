import { defineConfig } from "vite";

export default defineConfig({
    base: "/crane-planner-v2/",
    root: ".",
    publicDir: "public",
    build: {
        outDir: "dist",
        sourcemap: true,
        target: "es2022",
    },
    server: {
        port: 3000,
        open: true,
    },
    resolve: {
        alias: {
            "@": "/src",
        },
    },
});