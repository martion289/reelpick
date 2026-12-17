export interface MediaSummary {
  ratingKey: string;
  type: 'movie' | 'episode' | 'show' | 'season';
  title: string;
  grandparentTitle?: string;
  parentTitle?: string;
  parentIndex?: number;
  index?: number;
  year?: number;
  durationMs: number;
  viewOffsetMs?: number;
  thumb?: string;
  art?: string;
  summary?: string;
  rating?: number;
  genres?: string[];
  contentRating?: string;
  childCount?: number;
}

export type ParticipantRole = 'host' | 'guest';
export type UserRole = 'admin' | 'friend';

export interface Participant {
  id: string;
  name: string;
  role: ParticipantRole;
  isConnected: boolean;
}

export type SoloDeckCategory =
  | 'unwatched'
  | 'award-winning'
  | 'popular-now'
  | 'short-sweet'
  | 'throwback'
  | 'comfort-rewatch'
  | 'wildcard';

export const SOLO_DECK_CATEGORIES: Array<{
  id: SoloDeckCategory;
  label: string;
  badge: string;
  description: string;
}> = [
  {
    id: 'unwatched',
    label: 'Unwatched Gems',
    badge: 'Fresh to you',
    description: "Titles in your library you haven't watched yet"
  },
  {
    id: 'award-winning',
    label: 'Award-Worthy',
    badge: '7.8+ ★',
    description: 'Critically acclaimed & top audience-rated picks'
  },
  {
    id: 'popular-now',
    label: 'Popular Right Now',
    badge: 'Trending',
    description: 'Recent additions & most-watched hits on your server'
  },
  {
    id: 'short-sweet',
    label: 'Short & Sweet',
    badge: '< 100 min',
    description: 'Tight sub-100-minute movies for weeknights'
  },
  {
    id: 'throwback',
    label: 'Throwback Classics',
    badge: 'Pre-2010',
    description: 'Highest-rated classics released in 2010 or earlier'
  },
  {
    id: 'comfort-rewatch',
    label: 'Comfort Rewatch',
    badge: 'Favorites',
    description: "Watched favorites you haven't replayed recently"
  },
  {
    id: 'wildcard',
    label: 'Wildcard',
    badge: 'Anything Goes',
    description: 'Completely random draw across your chosen library'
  }
];

export interface SeasonalGenreOption {
  id: 'christmas' | 'halloween' | 'valentines' | 'summer';
  title: string;
  months: number[];
}

export const SEASONAL_GENRES: SeasonalGenreOption[] = [
  { id: 'christmas', title: 'Christmas', months: [11, 12] },
  { id: 'halloween', title: 'Halloween', months: [10] },
  { id: 'valentines', title: "Valentine's", months: [2] },
  { id: 'summer', title: 'Summer', months: [6, 7, 8] }
];

export function getInSeasonGenre(date = new Date()): SeasonalGenreOption | null {
  const month = date.getMonth() + 1;
  return SEASONAL_GENRES.find((s) => s.months.includes(month)) ?? null;
}

export function findSeasonalGenre(value: string | null | undefined): SeasonalGenreOption | null {
  if (!value) return null;
  const norm = value.trim().toLowerCase();
  return SEASONAL_GENRES.find((s) => s.id === norm || s.title.toLowerCase() === norm) ?? null;
}

export interface SoloDiscoverRequest {
  category: SoloDeckCategory;
  libraryFilter: string;
  genre?: string | null;
  unwatchedOnly?: boolean;
  deckSize: number;
}

export interface SoloDiscoverResponse {
  items: MediaSummary[];
  serverMachineId?: string;
  serverName?: string;
}

export interface SwipeMatchConfig {
  category?: SoloDeckCategory;
  libraryFilter: string; // 'movie' | 'show' | sectionKey
  genre: string | null; // null = Wildcard
  unwatchedOnly: boolean;
  deckSize: number;
}

export interface KnockoutMatchup {
  id: string;
  left: MediaSummary;
  right: MediaSummary;
  winnerKey?: string;
}

export interface KnockoutBracketState {
  roundNumber: number;
  roundTitle: string;
  roundContenderCount: number;
  matchups: KnockoutMatchup[];
  currentMatchIndex: number;
  byeItem: MediaSummary | null;
  nextRoundPool: MediaSummary[];
  eliminatedInSemis: MediaSummary[];
  runnerUp: MediaSummary | null;
  champion: MediaSummary | null;
  totalChoicesMade: number;
  totalChoicesRequired: number;
}

export interface KnockoutCoinFlip {
  id: string;
  leftTitle: string;
  rightTitle: string;
  leftThumb?: string;
  rightThumb?: string;
  winnerSide: 'left' | 'right';
  winnerTitle: string;
  triggeredBy: string;
  createdAtMs: number;
}

export interface SwipeKnockoutState extends KnockoutBracketState {
  votesByParticipantId: Record<string, string>;
  tied: boolean;
  lastTieBreakMessage?: string | null;
  lastCoinFlip?: KnockoutCoinFlip | null;
}

export interface SwipeMatchState {
  id: string;
  status: 'active' | 'finished';
  createdBy: string;
  config: SwipeMatchConfig;
  deck: MediaSummary[];
  likesByRatingKey: Record<string, string[]>;
  progressByParticipantId: Record<string, number>;
  matchedRatingKeys: string[];
  knockout?: SwipeKnockoutState | null;
  createdAtMs: number;
}

export interface RoomSnapshot {
  code: string;
  name: string;
  hasPin: boolean;
  serverMachineId?: string;
  serverName?: string;
  participants: Participant[];
  swipeMatch: SwipeMatchState | null;
  selfSwipeOrder?: string[];
  selfSwipedKeys?: string[];
}

export interface PlexLibrarySection {
  key: string;
  title: string;
  type: 'movie' | 'show';
}

export interface PlexGenre {
  title: string;
  keysBySection: Record<string, string>;
}

export interface AuthUser {
  role: UserRole;
  plexUserId: number;
  username: string;
  email?: string;
  thumb?: string;
  serverName?: string;
}

export interface SetupStatus {
  configured: boolean;
  serverName?: string;
  plexUrl?: string;
  allowPlexFriends?: boolean;
}

export interface DiscoveredPlexConnection {
  uri: string;
  local: boolean;
  relay: boolean;
  reachable: boolean;
  latencyMs?: number;
}

export interface DiscoveredPlexServer {
  name: string;
  machineIdentifier: string;
  owned: boolean;
  connections: DiscoveredPlexConnection[];
}

export interface RoomPublicInfo {
  code: string;
  name: string;
  hasPin: boolean;
  participantCount: number;
  hasAccess?: boolean;
  selfRole?: ParticipantRole;
  selfName?: string;
  hostAlreadyConnected?: boolean;
}

export interface AdminRoomInfo {
  code: string;
  name: string;
  hasPin: boolean;
  participantCount: number;
  deckSize: number;
  matchedCount: number;
  createdAtMs: number;
}

export interface AdminOverview {
  settings: {
    plexUrl: string;
    serverName: string;
    allowPlexFriends: boolean;
  };
  rooms: AdminRoomInfo[];
}
