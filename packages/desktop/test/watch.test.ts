import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { FileEvent } from '../src/shared/api'
import { hashText } from '../src/main/files'
import { watchBlueprint, type FileWatcher } from '../src/main/watch'

let dir: string
let path: string
let events: FileEvent[]
let watcher: FileWatcher | undefined

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'blueprint-watch-'))
  path = join(dir, 'blueprint.yaml')
  await writeFile(path, 'uno\n', 'utf8')
  events = []
})

afterEach(async () => {
  watcher?.close()
  watcher = undefined
  await rm(dir, { recursive: true, force: true })
})

const manual = () => {
  watcher = watchBlueprint(path, hashText('uno\n'), e => events.push(e), { useFsWatch: false })
  return watcher
}

describe('watchBlueprint', () => {
  it('non segnala nulla se il file non è cambiato', async () => {
    await manual().check()
    expect(events).toEqual([])
  })

  it('segnala un cambiamento una volta sola', async () => {
    const w = manual()
    await writeFile(path, 'due\n', 'utf8')
    await w.check()
    await w.check()
    expect(events).toEqual([{ kind: 'changed', text: 'due\n', hash: hashText('due\n') }])
  })

  it('ignora il testo che abbiamo appena salvato noi', async () => {
    const w = manual()
    await writeFile(path, 'nostro\n', 'utf8')
    w.markKnown(hashText('nostro\n'))
    await w.check()
    expect(events).toEqual([])
  })

  it('segnala il file eliminato, e di nuovo quando ricompare', async () => {
    const w = manual()
    await rm(path)
    await w.check()
    await w.check()
    await writeFile(path, 'uno\n', 'utf8')
    await w.check()
    expect(events).toEqual([{ kind: 'removed' }, { kind: 'changed', text: 'uno\n', hash: hashText('uno\n') }])
  })

  it('con il watcher di sistema raggruppa le scritture ravvicinate', async () => {
    watcher = watchBlueprint(path, hashText('uno\n'), e => events.push(e), { debounceMs: 100 })
    await writeFile(path, 'a\n', 'utf8')
    await writeFile(path, 'b\n', 'utf8')
    await writeFile(path, 'c\n', 'utf8')
    await expect.poll(() => events.length, { timeout: 3000 }).toBeGreaterThan(0)
    await new Promise(resolve => setTimeout(resolve, 300))
    expect(events).toEqual([{ kind: 'changed', text: 'c\n', hash: hashText('c\n') }])
  })

  it('dopo close non segnala più nulla', async () => {
    const w = manual()
    w.close()
    await writeFile(path, 'due\n', 'utf8')
    await w.check()
    expect(events).toEqual([])
  })
})
