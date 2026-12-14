import { createRegistry } from '../registry.ts'
import { cardThresholds } from './cards.ts'
import type { RuleModifier } from './types.ts'

const registry = createRegistry<string, RuleModifier>()

export function registerModifier(modifier: RuleModifier): () => void {
  return registry.register(modifier.id, modifier)
}

export function getModifier(id: string): RuleModifier | undefined {
  return registry.get(id) ?? (id === 'CARD_THRESHOLDS' ? registry.get('card-thresholds') : undefined)
}

export const listModifiers = registry.list

/** Preserve hook order. Reject unknown rules instead of silently solving a different game. */
export function resolveModifiers(ids: readonly string[] = []): RuleModifier[] {
  return ids.map(id => {
    const modifier = getModifier(id)
    if (!modifier) throw new RangeError('Unknown modifier: ' + id)
    return modifier
  })
}

registerModifier(cardThresholds)

export const heavenHellControl: RuleModifier = { id: 'heaven-hell-control' }
registerModifier(heavenHellControl)
