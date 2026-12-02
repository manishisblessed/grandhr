import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Vendor chunk groups — every entry is a hot library family that we want
 * loaded as its own chunk so the landing page only pulls what it needs and
 * subsequent navigations re-use cached vendor bundles.
 */
/**
 * Each entry contains either an exact package name or a prefix match (ending in `*`).
 * Order is preserved — first match wins.
 */
const vendorGroups = {
  'react-vendor': [
    'react', 'react-dom', 'react-router', 'react-router-dom', '@remix-run/*', 'scheduler',
    'react-reconciler', 'react-is', 'use-sync-external-store', 'react-dropzone', 'attr-accept',
    'file-selector', 'prop-types',
  ],
  'motion-vendor': ['framer-motion', 'motion-dom', 'motion-utils'],
  // NOTE: shared utilities (fflate, zustand, tiny-invariant, @babel/runtime,
  // raf, performance-now) must NOT live in a heavy group: jspdf also imports
  // fflate and eager app deps import @babel/runtime, which made the entry
  // chunk statically depend on pdf-vendor → three-vendor (~1.5MB preloaded on
  // the landing page). They fall through to tiny per-package chunks instead.
  'three-vendor': [
    'three', 'three-stdlib', 'three-mesh-bvh', 'meshline', 'maath', 'troika-*', 'webgl-sdf-generator',
    '@react-three/*', '@react-spring/*', '@monogrid/*', 'detect-gpu',
    'camera-controls', 'stats-gl', 'stats.js', 'hls.js', '@mediapipe/*', 'suspend-react',
    'tunnel-rat', '@use-gesture/*', 'react-use-measure', 'its-fine',
    'bidi-js', 'potpack', 'react-composer',
  ],
  'radix-vendor': [
    '@radix-ui/*', '@floating-ui/*', 'aria-hidden', 'react-remove-scroll', 'react-remove-scroll-bar',
    'react-style-singleton', 'use-callback-ref', 'use-sidecar', 'get-nonce',
    // dep of use-sidecar/react-remove-scroll; keeping it in three-vendor made
    // the eager radix graph statically pull the whole three.js chunk.
    'detect-node-es',
  ],
  'icons-vendor': ['lucide-react'],
  'query-vendor': ['@tanstack/*'],
  'charts-vendor': ['recharts', 'd3-*', 'victory-vendor', 'internmap', 'fast-equals', 'react-smooth'],
  'editor-vendor': [
    '@tiptap/*', 'prosemirror-*', 'orderedmap', 'rope-sequence', 'w3c-keyname', 'linkifyjs',
  ],
  'pdf-vendor': [
    'html2canvas', 'jspdf', 'jspdf-autotable', '@react-pdf/*', 'pdfkit', 'fontkit', 'restructure',
    'tiny-inflate', 'unicode-*', 'png-js', 'canvg', 'rgbcolor', 'stackblur-canvas',
    'svg-pathdata',
  ],
  'docx-vendor': ['mammoth', 'jszip', 'pako'],
  'form-vendor': ['react-hook-form', '@hookform/*'],
  'zod-vendor': ['zod'],
  'qrcode-vendor': ['qrcode.react', 'qrcode'],
  'sonner-vendor': ['sonner', 'react-hot-toast', 'goober'],
  'sentry-vendor': ['@sentry/*', '@sentry-internal/*'],
  'http-vendor': ['axios', 'follow-redirects', 'form-data'],
  'misc-vendor': [
    'date-fns', 'clsx', 'tailwind-merge', 'class-variance-authority', 'dompurify', 'tslib',
    'core-js', 'immer', 'eventemitter3', 'decimal.js-light', 'es-toolkit',
  ],
  'redux-vendor': [
    '@reduxjs/*', 'redux', 'redux-thunk', 'react-redux', 'reselect',
  ],
};

const matchPattern = (pkgPath, pattern) => {
  // pkgPath looks like "react-dom" or "@radix-ui/react-dialog"
  if (pattern.endsWith('/*')) {
    const prefix = pattern.slice(0, -2);
    return pkgPath === prefix || pkgPath.startsWith(prefix + '/');
  }
  if (pattern.endsWith('*')) {
    return pkgPath.startsWith(pattern.slice(0, -1));
  }
  return pkgPath === pattern;
};

const resolveVendorChunk = (id) => {
  // Normalise Windows backslashes; strip virtual-module markers (\0) and query
  // suffixes (?commonjs-proxy) so a package's proxy modules land in the SAME
  // chunk as the package itself. A fiber?commonjs-proxy left unassigned gets
  // colocated by Rollup into an eager chunk that then statically imports
  // three-vendor — which preloaded ~800KB of three.js on the landing page.
  const norm = id.replace(/^\0/, '').replace(/\\/g, '/').split('?')[0];
  if (!norm.includes('node_modules')) {
    // Pure Vite/Rollup helper modules (preload helper, commonjs helpers…) get
    // their own tiny chunk instead of being colocated into a heavy vendor one.
    if (id.startsWith('\0') || id.includes('commonjsHelpers') || id.includes('vite/preload-helper')) {
      return 'helpers';
    }
    return undefined;
  }
  // Pick out the topmost package name.
  const match = norm.match(/node_modules\/(@[^/]+\/[^/]+|[^/]+)/);
  if (!match) return undefined;
  const pkgPath = match[1];

  for (const [chunk, patterns] of Object.entries(vendorGroups)) {
    for (const pattern of patterns) {
      if (matchPattern(pkgPath, pattern)) {
        return chunk;
      }
    }
  }
  // Fallback: split anything else into a per-package chunk so we never
  // accidentally ship a giant catch-all bundle on the landing page.
  const safe = pkgPath.replace('@', '').replace(/\//g, '__');
  return `pkg-${safe}`;
};

export default defineConfig({
  plugins: [react()],
  root: '.',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
    sourcemap: false,
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks: (id) => resolveVendorChunk(id),
      },
    },
  },
  server: {
    port: 3000,
    open: true,
    middlewareMode: false,
  },
  publicDir: 'public',
  appType: 'spa',
});
