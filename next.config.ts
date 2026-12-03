import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // App Config became the App Config section of Settings
  async redirects() {
    return [{ source: '/app-config', destination: '/settings', permanent: false }];
  },
};

export default nextConfig;
