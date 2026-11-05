// Code-only SSE invalidation. Cards fetch authoritative, workspace-authorized snapshots.
export const coding = $state({revision:0});
export function invalidateCoding() { coding.revision++; }
