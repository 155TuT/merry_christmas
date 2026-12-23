import { readFile } from 'node:fs/promises'
import { build, context, type BuildOptions } from 'esbuild'

const dev = process.argv.includes('--dev')
const licenses = await Promise.all(
  ['three', 'lucide', '@lucide/lab'].map(
    async (name) => name + '\n' + (await readFile(`node_modules/${name}/LICENSE`, 'utf8')).trim(),
  ),
)

// All entry URLs in the page are relative. The same build works from a
// GitHub Pages project subpath and directly from disk without a module server.
const options: BuildOptions = {
  entryPoints: {
    index: 'src/index.html',
    'assets/scene': 'src/main.ts',
    'assets/menu': 'src/ui/menu.css',
    'assets/small-happiness': 'assets/albums/麗美 - SMALL HAPPINESS.flac',
  },
  loader: { '.html': 'copy', '.flac': 'copy' },
  outdir: 'dist',
  target: 'es2022',
  format: 'iife',
  bundle: true,
  minify: !dev,
  charset: 'utf8',
  logLevel: 'info',
  sourcemap: dev ? 'inline' : false,
  legalComments: 'none',
  banner: { js: '/*!\n' + licenses.join('\n\n') + '\n*/' },
}

if (dev) {
  const server = await context({
    ...options,
    write: false,
    footer: { js: "new EventSource('/esbuild').addEventListener('change', () => location.reload());" },
  })
  await server.watch()
  await server.serve({ host: '127.0.0.1', port: 5173 })
} else {
  await build(options)
}
