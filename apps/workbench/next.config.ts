import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

/**
 * The workbench is a local application. It is started by `scripts/launch.mjs`, which
 * binds 127.0.0.1 and supplies the per-run access secret, and it has no deployment
 * configuration. It reads the person's local records and
 * registered project directories, so it must never be hosted.
 */
const workspaceRoot = fileURLToPath(new URL('../../', import.meta.url));

/**
 * The build output folder. `.next` unless AX_WORKBENCH_DIST_DIR names another `.next-<name>`
 * folder, so a test build never replaces the files a running Axio is serving (a
 * replaced build makes an open window fail to load its chunks).
 */
const distDir = /^\.next-[a-z0-9-]{1,32}$/.test(process.env['AX_WORKBENCH_DIST_DIR'] ?? '') ? process.env['AX_WORKBENCH_DIST_DIR']! : '.next';

const config: NextConfig = {
  reactStrictMode: true,
  distDir,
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
        // Frames on Axio's pages (the Personal live preview) may load only loopback HTTP,
        // including any navigation inside them, so a link in a previewed app cannot pull
        // a remote site in. Nothing may frame Axio itself.
        { key: 'Content-Security-Policy', value: "frame-src http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'" },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Cache-Control', value: 'no-store' },
      ],
    }];
  },
};

export default config;
