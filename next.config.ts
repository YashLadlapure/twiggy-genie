import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PGlite ships a WASM build of Postgres; keep it (and pg) out of the bundler.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
};

export default nextConfig;
