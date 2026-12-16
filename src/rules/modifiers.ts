import { createRegistry } from '../registry.ts'
import { cardThresholds } from './cards.ts'
import { famRuleIds } from './fam.ts'
export { astaquilaActivation, famRuleIds } from './fam.ts'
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

// Draw and hand transformations, including Astaquila's one-time gauge change,
// have already happened by the time the bridge publishes a playable deal.
for (const id of [...Object.values(famRuleIds), 'reverse-glass-select']) {
  registerModifier(id === famRuleIds[13] ? {
    id,
    modifyDrink: (_, actor, __, proof) => actor === 'GODDESS' ? -proof : proof,
  } : { id })
}
