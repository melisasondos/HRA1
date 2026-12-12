import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { build } from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT_DIR, 'dist-server');
const PGLITE_DIST_DIR = path.join(ROOT_DIR, 'node_modules', '@electric-sql', 'pglite', 'dist');

async function buildServerBundle() {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // Rewrite relative asset path in @electric-sql/pglite contrib extension so
  // pg_trgm.tar.gz loads directly next to dist-server/server.mjs without node_modules.
  const pgliteAssetFixPlugin = {
    name: 'pglite-contrib-asset-fix',
    setup(pluginBuild) {
      pluginBuild.onLoad(
        { filter: /@electric-sql[\\/]+pglite[\\/]+dist[\\/]+contrib[\\/]+.*\.js$/ },
        async (args) => {
          const source = await fs.promises.readFile(args.path, 'utf8');
          return {
            contents: source.replace(/\.\.\/pg_trgm\.tar\.gz/g, './pg_trgm.tar.gz'),
            loader: 'js',
          };
        }
      );
    },
  };

  await build({
    entryPoints: [path.join(ROOT_DIR, 'server.ts')],
    outfile: path.join(OUT_DIR, 'server.mjs'),
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'esm',
    sourcemap: false,
    minify: false,
    logLevel: 'info',
    external: [
      'vite',
      '@vitejs/plugin-react',
      'esbuild',
      'tsx',
      'playwright',
      '@tailwindcss/vite',
      'pg-native',
    ],
    plugins: [pgliteAssetFixPlugin],
    banner: {
      js: [
        "import { createRequire as __createRequire } from 'module';",
        'const require = __createRequire(import.meta.url);',
      ].join('\n'),
    },
  });

  const requiredPgliteAssets = [
    'pglite.wasm',
    'pglite.data',
    'initdb.wasm',
    'pg_trgm.tar.gz',
  ];

  for (const fileName of requiredPgliteAssets) {
    const srcPath = path.join(PGLITE_DIST_DIR, fileName);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Missing required PGlite asset: ${srcPath}`);
    }
    fs.copyFileSync(srcPath, path.join(OUT_DIR, fileName));
  }

  const outFiles = fs.readdirSync(OUT_DIR);
  let totalBytes = 0;
  for (const f of outFiles) {
    totalBytes += fs.statSync(path.join(OUT_DIR, f)).size;
  }
  console.log(
    `[build-server] Bundled dist-server/server.mjs + PGlite assets (${outFiles.length} files, ${(
      totalBytes /
      1024 /
      1024
    ).toFixed(2)} MB)`
  );
}

buildServerBundle().catch((err) => {
  console.error('[build-server ERROR]', err);
  process.exitCode = 1;
});
