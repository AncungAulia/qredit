import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // `bun run preview` builds into its own folder, so a production preview can run beside `next dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
