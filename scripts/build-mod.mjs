// Impacchetta il core (con la libreria yaml) in un solo modulo ES dentro la mod,
// più le sue dichiarazioni di tipo: il modulo della mod non ha Node e non risolve node_modules.
// Genera tutto in una cartella temporanea e sostituisce mod/hooks/vendor solo se la build riesce.
import { execFileSync } from 'node:child_process'
import { renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const vendor = join(root, 'mod', 'hooks', 'vendor')
const staging = join(root, '.vendor-build')
const entry = join(root, 'packages', 'core', 'src', 'index.ts')

rmSync(staging, { recursive: true, force: true })

try {
  await build({
    entryPoints: [entry],
    outfile: join(staging, 'core.js'),
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['browser', 'module', 'main'],
    conditions: ['browser', 'default'],
    target: 'es2022',
    legalComments: 'eof',
    banner: { js: '// File generato da scripts/build-mod.mjs: non modificare. Sorgente: packages/core/src.' },
    logLevel: 'warning',
  })

  execFileSync(
    process.execPath,
    [
      join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
      '-p', join(root, 'packages', 'core', 'tsconfig.src.json'),
      '--noEmit', 'false', '--declaration', '--emitDeclarationOnly',
      '--rewriteRelativeImportExtensions', '--rootDir', join(root, 'packages', 'core', 'src'),
      '--outDir', join(staging, 'core-types'),
    ],
    { stdio: 'inherit' },
  )

  writeFileSync(
    join(staging, 'core.d.ts'),
    "// File generato da scripts/build-mod.mjs: non modificare.\nexport * from './core-types/index.js'\n",
  )
} catch (err) {
  rmSync(staging, { recursive: true, force: true })
  console.error('Build fallita: mod/hooks/vendor non è stato toccato.')
  throw err
}

rmSync(vendor, { recursive: true, force: true })
renameSync(staging, vendor)
console.log('mod/hooks/vendor aggiornato')
