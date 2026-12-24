import type { NextConfig } from "next";

const config: NextConfig = {
  // PGlite loads its WASM from disk, so it must not be bundled.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  outputFileTracingIncludes: { "/**": ["./data/*.json"] },
};
export default config;
