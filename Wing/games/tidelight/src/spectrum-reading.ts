export function readComponents(required: number, received: number) {
  return [1, 2, 4].filter(bit => (required | received) & bit).map(bit => ({
    bit,
    state: !(required & bit) ? 'excess' as const : received & bit ? 'received' as const : 'missing' as const
  }));
}
