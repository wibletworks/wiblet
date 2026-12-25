import type { Body, Field, Json, PageLink } from './contracts.ts';

export interface Destination { id: string; label: string; url: string }
/** `generation` rises on every switch, including a return to an earlier release, which gets a new `releaseId` too. Generation 0 is an empty site. */
export interface Serving { releaseId: string; generation: number }

export interface Difference {
  recordId: string;
  recordTitle: string;
  /** What the site calls an entry like this, such as “Artist”. Given only for one of an owner’s collections, and for a menu. */
  kind?: string;
  /** For one of those that the page design draws by itself: the ID of the field with its name. All its fields can be here then, and `kind` still says what it is. Left out for one that goes out only as a name. */
  drawn?: string;
  fieldId: string;
  live: Json;
  draft: Json;
  /** An owner put this field away, so `draft` is null whatever the draft still holds. It can only be taken off. */
  away?: true;
  changedBy?: string;
  /** Everything in the draft’s value since it last matched what is served is this person’s own. Left out when that isn’t known, or an agent did some of it. */
  mine?: true;
  /** Everyone else with a part in it, newest first, an agent with the person who let it in. */
  others?: string[];
  /** What is served was corrected after this draft value was written. Including the field needs a choice between the two. */
  corrected?: { releaseId: string };
}

/** What one destination serves of something an owner puts away: on how many entries’ pages, or null when that can’t be told, and what the first of them are called. */
export interface StillServed { destination: Destination; count: number | null; titles: string[] }

/** Something unresolved that stops a change going out. `message` must be safe for this reader to see. */
export interface Blocker { id: string; recordId: string; fieldId: string; message: string }

/** What the pictures and records in the values beside it are called, by field and ID. Only values this person was given. A schema without lists of its own needs these to say more than “we can’t show”. */
export interface Names { [fieldId: string]: { [id: string]: string } }

export interface Comparison {
  destination: Destination;
  serving: Serving;
  differences: Difference[];
  blockers: Blocker[];
  /** Each record listed above, whole, as `serving` has it. Read together with the rest, so a range is checked against the same release. */
  records: { [recordId: string]: Body };
  /** What each field listed above is now, by its own ID. An owner can add one while a screen is open, so these come before the schema the screen has. */
  fields?: Field[];
  names?: Names;
  /** Given when the site’s code has a newer page design than the one `serving` was drawn with. */
  design?: { live: string; next: string };
  /** This person may prepare, approve and publish their own work here, so one act may do all three. Each is still asked for and checked by itself. */
  alone?: true;
}

/** What to change about the release being served now. The value is explicit, so it may differ from the draft. */
export interface Change {
  recordId: string;
  fieldId: string;
  value: Json;
  /** The release whose correction this replaces, when `Difference.corrected` named one. Without it the server refuses. */
  replaces?: string;
  /** They saw it as put away, so it is only taken off while it still is. */
  away?: true;
}

export interface FreezeRequest {
  operationId: string;
  destinationId: string;
  expectedGeneration: number;
  changes: Change[];
  note: string;
  /** Also draw the pages with this newer design. Left out, the copy keeps the design being served. */
  design?: string;
  /** Exactly the paths the person agreed to take away, as in `RestoreRequest`. Left out, the copy may take none away. */
  removes?: string[];
}

export interface PageCheck {
  path: string;
  /** `earlier`: whole and unharmed, but from the release before or one still older. Whatever stands in between is holding on to it. */
  result: 'matched' | 'earlier' | 'different' | 'unreachable';
  /** The release it still came from, for `earlier`. */
  release?: string;
  /** The other address it was asked at, for a destination that has some. Left out for its own. */
  front?: string;
}
export interface Activation {
  operationId: string;
  releaseId: string;
  generation: number;
  by: string;
  at: string;
  /** Separate from the switch: a failed check doesn’t mean the switch failed. */
  check: { state: 'not-checked' | 'matched' | 'failed'; at?: string; pages: PageCheck[] };
}

/** Something wrong with the pages of a copy, compared with the release it starts from. */
export interface Finding {
  /** `hidden`: a page asks search engines to stay away. `file`: a picture or file is missing. `link`: a link inside the site leads to no page. */
  kind: 'hidden' | 'file' | 'link';
  /** `there`: the release has it too. `fixed`: only the release has it. */
  state: 'new' | 'there' | 'fixed';
  /** The copy can’t go out with it. It is among `blockers` too, in the same words. */
  stops?: true;
  /** What is missing, for `file` and `link`. */
  address?: string;
  /** The first pages that have it, and on how many it is. */
  pages: PageLink[];
  on: number;
  message: string;
}

/** What a check that the destination asks for has said about a copy. */
export interface Report {
  check: string;
  /** The version of the check that counts now. */
  version: string;
  /** `unstable`: it failed and passed on this same copy. Only `passed` lets the copy go out. The words for anything else are among `blockers` too. */
  state: 'missing' | 'failed' | 'unstable' | 'passed';
  message: string;
  /** Every report by the runner there is now, newest first. One for older rules or by an older version of the check doesn’t count. */
  said: { passed: boolean; version: string; at: string; counts: boolean; found: { path: string; what: string }[] }[];
}

/** A copy for another destination with the very same pages, and everything else that would be different there. */
export interface Together { id: string; digest: string; destination: Destination; base: Serving; policyVersion: string; changes: number; note: string; design?: { before: string; after: string }; restores?: { releaseId: string; part: RestorePart }; removes?: PageLink[]; drops?: string[] }

/** A fixed copy. Its content never changes; the server adds what has happened to it since. */
export interface Candidate {
  id: string;
  digest: string;
  destination: Destination;
  /** The release it was built on. */
  base: Serving;
  preparedBy: string;
  preparedAt: string;
  note: string;
  included: { recordId: string; recordTitle: string; kind?: string; /** As in a difference. */ drawn?: string; fieldId: string; before: Json; after: Json; differsFromDraft: boolean; /** An entry that was put away is taken off here, and its name still shows where something links to it. */ stays?: true }[];
  /** As in a comparison. */
  fields?: Field[];
  names?: Names;
  /** Draft changes that are not in this copy, as they stood when it was made. */
  leftOut: { recordId: string; recordTitle: string; kind?: string; drawn?: string; fieldId: string; changedBy?: string }[];
  /** Every page whose output differs from the base, worked out from the rendered pages. */
  pages: PageLink[];
  /** Pages served now that this copy takes away. */
  removes?: PageLink[];
  /** The page design before and after. The same unless this copy changes it. */
  design?: { before: string; after: string };
  /** Set when this copy brings back an earlier release, whole or only its page design. */
  restores?: { releaseId: string; part: RestorePart };
  /** Set when this copy was made out of what another destination serves. Someone who may not see all of that hears no more than what stops showing here. */
  brings?: Brings | { elsewhere: true; drops: string[] };
  policyVersion: string;
  /** Null when there is none or when it no longer counts; then `approvalEnded` says why. */
  approval: { by: string; at: string } | null;
  approvalEnded?: string;
  /** Unresolved now, on included fields or what they depend on. */
  blockers: Blocker[];
  /** What is wrong with its pages, what stops it first. Left out by a server that doesn’t look. */
  findings?: Finding[];
  /** Left out when its destination asks for none. */
  reports?: Report[];
  activation: Activation | null;
  /** Read from the destination itself, never from a record of the last publish. Null when it can’t be read. */
  serving: Serving | null;
  /** True, or the reason to show. The server checks again when the action arrives. */
  may: { approve: true | string; publish: true | string };
  /** One that this person could approve in the same act. */
  together?: Together;
}

/** Which side goes into a copy that is brought from one destination to another. The source is where it comes from. */
export type Take = 'source' | 'target';
export interface BringChoice {
  recordId: string;
  /** Null for an entry that only one side has. */
  fieldId: string | null;
  take: Take;
}
/** One value, or one whole entry, that isn’t the same on both sides. */
export interface BringLine extends Omit<BringChoice, 'take'> {
  recordTitle: string;
  kind?: string;
  drawn?: string;
  /** For a whole entry: the side that has it. */
  has?: Take;
  source: Json;
  target: Json;
  /** What the copy gets as things stand. Null while someone has to choose. */
  take: Take | null;
  /** The release on the target that last changed it, for one that only the target changed or both did. */
  since?: string;
  /** It goes into the copy, but nobody will see it there: the page design or the page’s template has no place for it, or the page has no address. */
  unseen?: true;
}
export interface Brings {
  from: Destination & Serving;
  /** The releases both sides come from. Empty when they have nothing in common yet. Null for one on a destination this person may not see. */
  base: (string | null)[];
  /** Exactly what the source serves, with nothing of the target’s kept. */
  exact: boolean;
  /** What the source has otherwise and this copy leaves as the target had it. */
  kept: BringLine[];
  /** Fields that aren’t empty and that will stop showing, everywhere or only on a page that gets another template. */
  drops: string[];
}
/** What going from one destination to another would do now. */
export interface Between {
  from: Destination & Serving;
  to: Destination & Serving;
  /** As in `Brings`. */
  base: (string | null)[];
  /** Only the source changed these since. */
  goes: BringLine[];
  /** Only the target changed these since, as a live correction does. */
  kept: BringLine[];
  /** Both did, or nobody can say what it was before. */
  choose: BringLine[];
  /** Left out when both have the same page design. */
  design?: { source: string; target: string; verdict: 'goes' | 'kept' | 'choose'; take: Take | null; since?: string };
  exact: boolean;
  /** Nothing would change. */
  nothing: boolean;
  /** To be named in the request, so nobody loses them unseen. A field can be here for several pages. */
  drops: { fieldId: string; recordId: string; recordTitle: string }[];
  removes: PageLink[];
  /** Why no copy can be made of this as it stands, for this reader. */
  wrong: string[];
  fields?: Field[];
  names?: Names;
}
export interface BringRequest {
  operationId: string;
  from: string;
  /** What the source served when the person looked. */
  releaseId: string;
  to: string;
  expectedGeneration: number;
  choices: BringChoice[];
  design?: Take;
  /** Fields and pages that the person agreed to lose. */
  drops: string[];
  removes: string[];
  note: string;
}
export interface StageGateway {
  /** Null when this person can’t see all of both sides, or takes no part in one. */
  between(request: { from: string; to: string; choices?: BringChoice[]; design?: Take }): Promise<Between | null>;
  bring(request: BringRequest): Promise<FreezeResult>;
  /**
   * An address that shows a whole copy to this person in a window of its own. It opens once and within a minute, so ask for it at each press. The copy
   * is there for an hour, or for `hours` up to 24. If this person has it open already, `until` stays what it was. Null when they can’t open it, or none can be shown here.
   */
  preview(request: { candidateId: string; hours?: number }): Promise<{ url: string; until: string } | null>;
  /** Ends what this person opened of it, in every window. */
  endPreview(request: { candidateId: string }): Promise<void>;
}

/** Names exactly what the person saw. The server refuses if any part is no longer true. */
export interface Intent {
  operationId: string;
  candidateId: string;
  digest: string;
  destinationId: string;
  expectedGeneration: number;
  policyVersion: string;
}

/** `also`: a copy for another destination, as `Candidate.together` gave it. Both are approved, or neither. */
export interface ApproveRequest extends Intent { also?: Intent }

export type FreezeResult = { status: 'frozen'; candidateId: string } | Refusal;
export type ActResult = { status: 'applied' } | Refusal;
export type Refusal =
  /** The destination, policy, approval or blockers changed since the person looked. Nothing was done. */
  | { status: 'changed'; message: string; /** The pages a copy would take away, when the request didn’t agree to exactly these. */ removes?: PageLink[] }
  | { status: 'denied' };

/**
 * A rejected promise means the outcome is unknown. The admin then asks `operation`; it never sends the action again.
 * A browser may: Chromium repeats a POST whose reused connection dropped. The same `operationId` must therefore act at most once.
 * The actor comes from the authenticated session, not from these arguments.
 */
export interface ReleaseGateway {
  /** Everything that differs, in every entry this person may see. `recordId` is the one they came from, if any. */
  compare(request: { recordId?: string; destinationId: string }): Promise<Comparison | null>;
  freeze(request: FreezeRequest): Promise<FreezeResult>;
  candidate(candidateId: string): Promise<{ status: 'ok'; candidate: Candidate } | { status: 'missing' } | { status: 'denied' }>;
  approve(request: ApproveRequest): Promise<ActResult>;
  activate(intent: Intent): Promise<ActResult>;
  /** Reads the published pages back and records the result against this activation. */
  check(request: { candidateId: string; generation: number }): Promise<void>;
  /**
   * `not-applied` is final: the server must make sure that ID can no longer take effect, even if the request is still travelling.
   * `unknown` means ask again later.
   */
  operation(operationId: string): Promise<{ status: 'applied'; candidateId: string } | { status: 'not-applied' } | { status: 'unknown' }>;
}

/** `all`: that release exactly as it was. `design`: today’s content in that release’s page design. */
export type RestorePart = 'all' | 'design';
export interface PastRelease {
  releaseId: string;
  generation: number;
  by: string;
  at: string;
  note: string;
  /** What visitors get now. */
  current: boolean;
  /** What reading its pages back found, the last time that was done. Left out by a server that doesn’t say. */
  check?: Activation['check']['state'];
  /** Its page design isn’t the one served now. */
  otherDesign: boolean;
  /** Pages served now that bringing all of it back would take away. */
  removes: PageLink[];
}
export interface RestoreRequest {
  operationId: string;
  destinationId: string;
  expectedGeneration: number;
  releaseId: string;
  part: RestorePart;
  /** Exactly the paths the person agreed to take away. The server refuses if that isn’t what would happen. */
  removes: string[];
  note: string;
}
/** A copy that could still go out: it was built on what is served now and hasn’t been published. */
export interface WaitingCopy { candidateId: string; preparedBy: string; preparedAt: string; note: string; changes: number; approved: boolean; /** Whether the person who asks may approve it. Never for one that is approved. */ mayApprove: boolean }
/** Earlier releases. Restoring makes a fixed copy that needs its own approval. It never touches a draft. */
export interface ReleaseHistory {
  /** Newest first. Null when this person has nothing to do with the destination. */
  releases(destinationId: string): Promise<PastRelease[] | null>;
  /** Newest first, only copies this person may open. Null as above. */
  waiting(destinationId: string): Promise<WaitingCopy[] | null>;
  restore(request: RestoreRequest): Promise<FreezeResult>;
}
