/**
 * The signed-in user's own state on things the server returned (liked, saved,
 * following, seen). The HTTP mappers report it here; the social store
 * registers as the listener and keeps it, so screens read one source.
 * Pure TypeScript: no store or native imports.
 */
export interface ViewerFacts {
  posts?: { id: string; liked: boolean; saved: boolean }[];
  comments?: { id: string; liked: boolean }[];
  users?: { id: string; following: 'none' | 'pending' | 'accepted'; blocked: boolean }[];
  stories?: { id: string; seen: boolean }[];
}

type Sink = (facts: ViewerFacts) => void;
let sink: Sink | null = null;

export function setViewerSink(next: Sink | null) {
  sink = next;
}

export function reportViewer(facts: ViewerFacts) {
  sink?.(facts);
}
