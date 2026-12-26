// Proposed SDK surface only. Host binds each operation separately.
export const capability = { capability: 'storage.atomic-intervals', major: 1, required: true } as const
export type Slot = { ref: string; revision: number; start: number; end: number }
export type Claim = Pick<Slot, 'ref' | 'revision'> & { key: string; units: number }
export type Result = { receipt: string; replayed: boolean } |
  { error: 'denied' | 'invalid' | 'stale' | 'full' | 'key-conflict' | 'outcome-unknown' }
export type Operations = {
  read: (ref: string) => Slot | { error: 'denied' }
  claim: (request: Claim) => Result
}
