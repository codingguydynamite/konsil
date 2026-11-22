// @ts-check
"use strict";

// Bundles the extension entry point into dist/extension.js for VS Code to load.
// `vscode` is external because it is provided by the runtime, not the bundle.
const esbuild = require("esbuild");

/** @type {import('esbuild').BuildOptions} */
const options = {
  entryPoints: ["src/extension.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node18",
  outfile: "dist/extension.js",
  external: ["vscode"],
  sourcemap: true,
  logLevel: "info"
};

esbuild.build(options).catch((err) => {
  console.error(err);
  process.exit(1);
});
