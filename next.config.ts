import type { NextConfig } from "next";

// Configuracion de Next.js para Licorera 31.
// Desactivamos cacheComponents para garantizar que los precios actualizados
// desde /admin se muestren siempre en tiempo real con `dynamic = 'force-dynamic'`.
const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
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
