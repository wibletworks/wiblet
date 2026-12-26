// Browser-safe Test review contract. No authority or job handles.
export type Action = 'status' | 'request' | 'acknowledge' | 'handled';
export type Command = { resource: string; version: number; request: string };
type Phase = 'open' | 'requested' | 'acknowledged' | 'handled' | 'confirmed';
export type View = {
  stage: 'test'; resource: string; version: number; phase: Phase;
  evidence: 'unknown' | 'job-confirmed'; delivery: 'unverified';
  review: 'operations' | 'duty-owner' | 'closed'; deadline: number;
  observed: number; freshness: 'recent' | 'stale'; next: Exclude<Action,'status'>[];
};
