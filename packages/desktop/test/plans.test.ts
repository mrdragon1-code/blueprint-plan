import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { MAX_PLAN_BYTES, listPlans, readPlan } from '../src/main/plans'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'blueprint-plans-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('listPlans', () => {
  it('elenca solo i file .md, dal più recente', async () => {
    await writeFile(join(dir, 'vecchio.md'), 'a')
    await writeFile(join(dir, 'nuovo.md'), 'b')
    await writeFile(join(dir, 'note.txt'), 'c')
    await mkdir(join(dir, 'cartella.md'))
    await utimes(join(dir, 'vecchio.md'), new Date(2020, 0, 1), new Date(2020, 0, 1))
    const plans = await listPlans(dir)
    expect(plans.map(p => p.name)).toEqual(['nuovo.md', 'vecchio.md'])
  })

  it('rispetta il limite', async () => {
    for (let i = 0; i < 5; i++) await writeFile(join(dir, `p${i}.md`), String(i))
    expect(await listPlans(dir, 3)).toHaveLength(3)
  })

  it('una cartella mancante vuol dire nessun piano', async () => {
    expect(await listPlans(join(dir, 'manca'))).toEqual([])
  })
})

describe('readPlan', () => {
  it('restituisce nome e testo', async () => {
    const path = join(dir, 'piano.md')
    await writeFile(path, '# Piano\nTASKS.CREATE\n')
    expect(await readPlan(path)).toEqual({ path, name: 'piano.md', text: '# Piano\nTASKS.CREATE\n' })
  })

  it('rifiuta un file troppo grande per essere un piano', async () => {
    const path = join(dir, 'enorme.md')
    await writeFile(path, 'x'.repeat(MAX_PLAN_BYTES + 1))
    await expect(readPlan(path)).rejects.toThrow('2 MB')
  })

  it('rifiuta una cartella', async () => {
    await mkdir(join(dir, 'cartella.md'))
    await expect(readPlan(join(dir, 'cartella.md'))).rejects.toThrow('non è un file')
  })
})
