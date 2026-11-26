import { link, lstat, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { hashText, readBlueprint, saveBlueprint } from '../src/main/files'

let dir: string
let path: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'blueprint-desktop-'))
  path = join(dir, 'blueprint.yaml')
  await writeFile(path, 'version: 1\n', 'utf8')
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('readBlueprint', () => {
  it('restituisce testo, nome e hash del testo esatto', async () => {
    const file = await readBlueprint(path)
    expect(file).toEqual({ path, name: 'blueprint.yaml', text: 'version: 1\n', hash: hashText('version: 1\n') })
  })
})

describe('hashText', () => {
  it('distingue i fine riga: un cambio da LF a CRLF è una modifica', () => {
    expect(hashText('a\nb\n')).not.toBe(hashText('a\r\nb\r\n'))
  })
})

describe('saveBlueprint', () => {
  it('scrive se il disco ha ancora la versione attesa', async () => {
    const result = await saveBlueprint(path, 'version: 1\nnodes: []\n', hashText('version: 1\n'))
    expect(result).toEqual({ kind: 'saved', hash: hashText('version: 1\nnodes: []\n') })
    expect(await readFile(path, 'utf8')).toBe('version: 1\nnodes: []\n')
  })

  it('non scrive se il file è cambiato nel frattempo e restituisce la versione su disco', async () => {
    await writeFile(path, 'version: 1\n# di qualcun altro\n', 'utf8')
    const result = await saveBlueprint(path, 'mio\n', hashText('version: 1\n'))
    expect(result).toEqual({ kind: 'conflict', text: 'version: 1\n# di qualcun altro\n', hash: hashText('version: 1\n# di qualcun altro\n') })
    expect(await readFile(path, 'utf8')).toBe('version: 1\n# di qualcun altro\n')
  })

  it('segnala il file eliminato senza ricrearlo', async () => {
    await rm(path)
    expect(await saveBlueprint(path, 'mio\n', hashText('version: 1\n'))).toEqual({ kind: 'missing' })
    await expect(readFile(path, 'utf8')).rejects.toThrow()
  })

  it('senza hash atteso scrive comunque, anche un file eliminato', async () => {
    await rm(path)
    expect((await saveBlueprint(path, 'ricreato\n', null)).kind).toBe('saved')
    expect(await readFile(path, 'utf8')).toBe('ricreato\n')
  })

  it('non lascia file temporanei nella cartella', async () => {
    await saveBlueprint(path, 'uno\n', hashText('version: 1\n'))
    await saveBlueprint(path, 'due\n', hashText('uno\n'))
    expect(await readdir(dir)).toEqual(['blueprint.yaml'])
  })

  it('un file con più collegamenti fisici resta collegato', async () => {
    const other = join(dir, 'copia.yaml')
    await link(path, other)
    await saveBlueprint(path, 'nuovo\n', hashText('version: 1\n'))
    expect(await readFile(other, 'utf8')).toBe('nuovo\n')
  })

  it('un collegamento simbolico resta tale e si scrive nel file a cui punta', async ({ skip }) => {
    const linkPath = join(dir, 'collegamento.yaml')
    // Su Windows creare collegamenti simbolici richiede la modalità sviluppatore.
    if (!(await symlink(path, linkPath).then(() => true, () => false))) skip()
    await saveBlueprint(linkPath, 'nuovo\n', hashText('version: 1\n'))
    expect((await lstat(linkPath)).isSymbolicLink()).toBe(true)
    expect(await readFile(path, 'utf8')).toBe('nuovo\n')
  })

  it('restituisce il fallimento invece di lanciare', async () => {
    const result = await saveBlueprint(join(dir, 'manca', 'blueprint.yaml'), 'x', null)
    expect(result.kind).toBe('failed')
  })
})
