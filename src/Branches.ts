import type { Engine } from './wasm/pixeltrace'
import { MAX_BRANCHES, MAX_EVENTS, type BranchInfo, type Branch, type View } from './protocol'

type RecordEntry = Omit<BranchInfo, 'bytes' | 'events'> & { engine: Engine }

export class Branches {
  private entries = new Map<Branch, RecordEntry>()
  private sequence = 0
  active: Branch = 'Original'
  constructor(engine: Engine) {
    this.entries.set('Original', {
      engine,
      id: 'Original',
      name: 'Original',
      parent: null,
      parentName: null,
      forkAt: 0,
      edits: [],
    })
  }
  entry(id = this.active) {
    const entry = this.entries.get(id)
    if (!entry) throw Error('Branch no longer exists')
    return entry
  }
  describe(id: Branch) {
    const { engine, ...data } = this.entry(id)
    return {
      ...data,
      parentName: data.parent ? (this.entries.get(data.parent)?.name ?? data.parentName) : null,
      events: engine.end(),
      bytes: engine.allocated_bytes(),
    }
  }
  list() {
    return [...this.entries.keys()].map((id) => this.describe(id))
  }
  switch(id: Branch) {
    this.entry(id)
    this.active = id
  }
  free() {
    for (const item of this.entries.values()) item.engine.free()
    this.entries.clear()
  }
  remaining() {
    let count = MAX_EVENTS
    for (const { engine } of this.entries.values()) count -= engine.end()
    return count
  }
  // Previously recorded events never consume a second slot when replayed.
  budget() {
    const { engine } = this.entry()
    return this.remaining() + engine.end() - engine.time()
  }
  fork(address: number, width: number, value: number) {
    if (this.entries.size >= MAX_BRANCHES)
      throw Error('Branch limit reached. Remove an experiment first.')
    const parent = this.entry()
    const forkAt = parent.engine.time()
    if (forkAt + 1 > this.remaining())
      throw Error('Session event limit reached. Remove an experiment first.')
    const next = parent.engine.fork(address, width, value)
    try {
      const edits = (JSON.parse(next.view(0, 0)) as View).patches
      let id: string
      do {
        this.sequence++
        id = this.sequence === 1 ? 'Experiment' : 'Experiment ' + this.sequence
      } while ([...this.entries.values()].some((entry) => entry.name.toLowerCase() === id.toLowerCase()))
      this.entries.set(id, {
        id,
        name: id,
        engine: next,
        parent: parent.id,
        parentName: parent.name,
        forkAt,
        edits,
      })
      this.active = id
    } catch (error) {
      next.free()
      throw error
    }
  }
  rename(id: Branch, requested: string) {
    const entry = this.entry(id)
    if (!entry.parent) throw Error('Original is read-only.')
    const name = requested.trim()
    if (!name || name.length > 28) throw Error('Enter a name with 1–28 characters.')
    if (
      [...this.entries.values()].some((e) => e.id !== id && e.name.toLowerCase() === name.toLowerCase())
    )
      throw Error('That branch name is already in use.')
    entry.name = name
  }
  remove(id: Branch) {
    const entry = this.entry(id)
    if (!entry.parent) throw Error('Original cannot be removed.')
    for (const child of this.entries.values())
      if (child.parent === id) child.parentName = entry.name + ' (removed)'
    if (this.active === id) this.active = this.entries.has(entry.parent) ? entry.parent : 'Original'
    this.entries.delete(id)
    entry.engine.free()
  }
}
