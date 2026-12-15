import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

/**
 * The workbench is a local application. It is started by `scripts/launch.mjs`, which
 * binds 127.0.0.1 and supplies the per-run access secret, and it has no deployment
 * configuration. It reads the person's local records and
 * registered project directories, so it must never be hosted.
 */
const workspaceRoot = fileURLToPath(new URL('../../', import.meta.url));

const config: NextConfig = {
  reactStrictMode: true,
  // The shared reference package ships TypeScript source, compiled with this app.
  transpilePackages: ['@ax-harness/reference'],
  poweredByHeader: false,
  // The task terminal's pseudoterminal is a native module, loaded from node_modules as is.
  serverExternalPackages: ['node-pty'],
  // Building prints "dynamic filesystem access causes tracing of the whole project"
  // for core's inventory and git readers, which take paths at run time. Tracing only
  // matters for deployment bundles, and this application is never deployed.
  turbopack: { root: workspaceRoot },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Cache-Control', value: 'no-store' },
      ],
    }];
  },
};

export default config;
