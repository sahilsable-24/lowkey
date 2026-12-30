import type { NextConfig } from "next";

// Where the API runs. The browser never sees this address; it only talks to /api.
const backendUrl = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  // Lets a phone on the same Wi-Fi open the website while developing.
  allowedDevOrigins: ["192.168.1.3"],
  agentRules: false,
  experimental: { agentUpgrade: false },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return [
      // The live connection. The backend only answers with the slash at the end.
      { source: "/api/socket.io", destination: `${backendUrl}/socket.io/` },
      { source: "/api/:path*", destination: `${backendUrl}/:path*` },
    ];
  },
};

export default nextConfig;
