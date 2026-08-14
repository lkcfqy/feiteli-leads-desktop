import { build } from "esbuild";

const common = {
  bundle: true,
  platform: "node",
  target: "node24",
  sourcemap: true,
  external: ["electron"],
  logLevel: "info",
};

await Promise.all([
  build({
    ...common,
    entryPoints: ["src/electron/main.ts"],
    outfile: "dist-electron/main.cjs",
    format: "cjs",
  }),
  build({
    ...common,
    entryPoints: ["src/electron/preload.ts"],
    outfile: "dist-electron/preload.cjs",
    format: "cjs",
  }),
]);
