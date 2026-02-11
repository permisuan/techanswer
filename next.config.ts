import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler: true,
  allowedDevOrigins: [
    'techanswer.permisuan.com',
    '192.168.1.101',
  ],
};

export default nextConfig;
