import type { MosaicText } from "@/lib/studio/mosaic";

export type PropertySummary = {
  id: string;
  title: string;
  offer: string;
  place: string;
  price: string;
  image: string | null;
  photos: string[];
  live: boolean;
  /** « Mosaïque animée » poster lines from the listing (price and phone locked). */
  mosaicText?: MosaicText;
};

export type ConversationItem = {
  id: string;
  title: string;
  propertyId: string | null;
  voiceKey: string | null;
  createdAt: string;
  updatedAt: string;
  /** Who started the project. */
  author: string | null;
  isMine: boolean;
  /** "video" arrives with the template render; "carousel" with a social-carousels import. */
  kind: "chat" | "visual" | "video" | "carousel";
  /** Every filter the project matches (a property project can hold visuals too). */
  contains: Array<"chat" | "visual" | "video" | "carousel">;
  /** The latest result, for the history line ("Script v3", "Voix off (Sandrine) prête"). */
  summary: string | null;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt?: string;
};

export type Artifact = {
  id: string;
  kind: "script" | "voiceover" | "image" | "captions" | "video" | "carousel";
  title: string;
  text: string;
  voiceKey: string | null;
  pinned: boolean;
  createdAt: string;
  meta: Record<string, unknown>;
  url: string | null;
  downloadUrl: string | null;
};

export type JobTool = "poster" | "greeting" | "cutout" | "captions";

export type RunningJob = { id: string; tool: JobTool | null };

export type PosterCheckField = {
  key: "price" | "phone" | "place" | "line";
  label: string;
  expected: string;
  found: boolean;
};

export type ConversationDetail = {
  conversation: {
    id: string;
    title: string;
    propertyId: string | null;
    /** Set when the project was started from a property request. */
    propertyRequestId: string | null;
    voiceKey: string | null;
    isMine: boolean;
  };
  property: PropertySummary | null;
  messages: ChatMessage[];
  artifacts: Artifact[];
  jobs: RunningJob[];
};

export type SpeechReplacement = { term: string; spoken: string; count: number };

export type Budget = {
  capUsd: number;
  usedUsd: number;
  remainingUsd: number;
  fcfaPerUsd: number;
  /** Videos (HeyGen) have their own monthly pot, separate from voices and images. */
  video?: { capUsd: number; usedUsd: number; remainingUsd: number };
};

export type Estimate = {
  spokenCharacters: number;
  /** Exactly what is sent to the voice, after the glossary. */
  spokenText: string;
  replacements: SpeechReplacement[];
  maxCharacters: number;
  tooLong: boolean;
  estimateUsd: number;
  capUsd: number;
  usedUsd: number;
  remainingUsd: number;
  fcfaPerUsd: number;
};

export const FIRST_DRAFT_REQUEST = "Écris un script de voix off pour ce bien.";
