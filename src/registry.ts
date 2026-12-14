/** Temporary overrides can be disposed in any order, including during tests. */
export function createRegistry<K, T>() {
  const entries = new Map<K, { value: T }[]>()
  function register(id: K, value: T): () => void {
    const stack = entries.get(id) ?? []
    const entry = { value }
    stack.push(entry)
    entries.set(id, stack)
    return () => {
      const index = stack.indexOf(entry)
      if (index < 0) return
      stack.splice(index, 1)
      if (!stack.length) entries.delete(id)
    }
  }
  return {
    register,
    get: (id: K) => entries.get(id)?.at(-1)?.value,
    list: () => Array.from(entries.values(), stack => stack.at(-1)!.value),
  }
}
