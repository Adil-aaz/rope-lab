import type { Knot } from './catalog.ts'
import type { Recording } from '../physics/session.ts'
type Entry = { seen: boolean; help: boolean; wins: string[] }
export class Progress {
  persistent = true
  private key = 'rope.lessons.v1'
  private book: Record<Knot, Entry> = {
    K01: { seen: false, help: false, wins: [] },
    K02: { seen: false, help: false, wins: [] },
  }
  constructor() {
    try {
      const raw = JSON.parse(localStorage.getItem(this.key) || '{}')
      for (const id of ['K01', 'K02'] as const) {
        const value = raw[id]
        if (Array.isArray(value?.wins))
          this.book[id] = {
            seen: !!value.seen,
            help: !!value.help,
            wins: [...new Set<string>(value.wins.filter((v: unknown) => typeof v === 'string'))].slice(
              0,
              2,
            ),
          }
      }
    } catch {
      this.persistent = false
    }
  }
  rank(k: Knot) {
    const b = this.book[k]
    return b.wins.length > 1 ? 4 : b.wins.length ? 3 : b.help ? 2 : b.seen ? 1 : 0
  }
  save(k: Knot, log?: Recording, help = false) {
    const b = this.book[k]
    b.seen = true
    if (log && help) b.help = true
    if (log && !help && b.wins.length < 2) {
      const moves = log.events.flatMap((e) => e.actions ?? [])
      if (moves.filter((a) => a.type === 'Move').length < 3) return
      // Ignore timing, pauses and nonphysical UI actions in the replay key.
      let hash = 2166136261
      for (const c of JSON.stringify(moves, (_, v) => (typeof v === 'number' ? Math.round(v * 10000) : v)))
        hash = Math.imul(hash ^ c.charCodeAt(0), 16777619)
      if (!b.wins.includes(String(hash))) b.wins.push(String(hash))
    }
    try {
      localStorage.setItem(this.key, JSON.stringify(this.book))
    } catch {
      this.persistent = false
    }
  }
}
