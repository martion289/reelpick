import { z } from 'zod';
import type {
  MediaSummary,
  Participant,
  RoomSnapshot,
  SwipeMatchState
} from './types.js';

export const SoloDeckCategorySchema = z.enum([
  'unwatched',
  'award-winning',
  'popular-now',
  'short-sweet',
  'throwback',
  'comfort-rewatch',
  'wildcard'
]);

export const SwipeMatchConfigSchema = z.object({
  category: SoloDeckCategorySchema.optional(),
  libraryFilter: z.string().min(1).max(32).default('movie'),
  genre: z.string().min(1).max(60).nullable().default(null),
  unwatchedOnly: z.boolean().default(true),
  deckSize: z.number().int().min(5).max(50).default(20)
});

export const ClientEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('room:kick'),
    participantId: z.string().min(1).max(120)
  }),
  z.object({
    type: z.literal('swipe:start'),
    config: SwipeMatchConfigSchema
  }),
  z.object({
    type: z.literal('swipe:vote'),
    ratingKey: z.string().min(1).max(64),
    decision: z.enum(['yes', 'no'])
  }),
  z.object({
    type: z.literal('swipe:close')
  }),
  z.object({
    type: z.literal('swipe:knockoutStart')
  }),
  z.object({
    type: z.literal('swipe:knockoutVote'),
    ratingKey: z.string().min(1).max(64)
  }),
  z.object({
    type: z.literal('swipe:knockoutTieBreak'),
    mode: z.enum(['coinflip', 'pick']),
    ratingKey: z.string().min(1).max(64).optional()
  })
]);

export type ClientEvent = z.infer<typeof ClientEventSchema>;

export type ServerEvent =
  | {
      type: 'room:snapshot';
      snapshot: RoomSnapshot;
      selfParticipantId: string;
      selfRole: 'host' | 'guest';
    }
  | {
      type: 'room:participants';
      participants: Participant[];
    }
  | {
      type: 'room:notice';
      level: 'info' | 'warning';
      message: string;
    }
  | {
      type: 'room:kicked';
      reason: string;
    }
  | {
      type: 'swipe:updated';
      swipeMatch: SwipeMatchState | null;
      selfSwipeOrder?: string[];
      selfSwipedKeys?: string[];
    }
  | {
      type: 'swipe:match';
      media: MediaSummary;
    }
  | {
      type: 'error';
      code: string;
      message: string;
    };
