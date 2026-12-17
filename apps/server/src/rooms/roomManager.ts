import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  advanceKnockoutBracket,
  createKnockoutBracket,
  type AdminRoomInfo,
  type KnockoutCoinFlip,
  type MediaSummary,
  type Participant,
  type ParticipantRole,
  type RoomPublicInfo,
  type RoomSnapshot,
  type ServerEvent,
  type SwipeKnockoutState,
  type SwipeMatchConfig,
  type SwipeMatchState
} from '@reelpick/shared';
import { hashPin, verifyPin } from '../auth/tokens.js';
import { PlexClient, shuffleCopy } from '../plex/client.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RESERVED_SLUGS = new Set([
  'new',
  'admin',
  'setup',
  'api',
  'ws',
  'room',
  'session',
  'swipe',
  'login',
  'logout',
  'health'
]);

export function validateVanitySlug(rawSlug: string): string {
  const cleaned = rawSlug.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/.test(cleaned)) {
    throw new Error(
      'Custom session URL must be 3–32 characters using lowercase letters, numbers, or hyphens.'
    );
  }
  if (RESERVED_SLUGS.has(cleaned)) {
    throw new Error(`"${cleaned}" is a reserved name. Please choose another session URL.`);
  }
  return cleaned;
}

interface ParticipantEntry {
  id: string;
  name: string;
  role: ParticipantRole;
  isConnected: boolean;
  sockets: Set<WebSocket>;
  lastDisconnectedAtMs?: number;
}

interface SwipeMatchInternal {
  id: string;
  status: 'active' | 'finished';
  createdBy: string;
  config: SwipeMatchConfig;
  deck: MediaSummary[];
  likesByRatingKey: Map<string, Set<string>>;
  swipedByParticipant: Map<string, Set<string>>;
  orderByParticipant: Map<string, string[]>;
  matchedRatingKeys: string[];
  knockout: SwipeKnockoutState | null;
  createdAtMs: number;
}

export interface RoomInstance {
  code: string;
  name: string;
  pinHash: string | null;
  participants: Map<string, ParticipantEntry>;
  kickedParticipantIds: Set<string>;
  swipeMatch: SwipeMatchInternal | null;
  hostPlexToken?: string;
  hostUsername?: string;
  createdAtMs: number;
  lastActiveAtMs: number;
}

export interface RoomManagerDeps {
  getPlexClient: () => PlexClient | null;
  getPlexUrl: () => string;
  getServerMeta?: () => { serverMachineId?: string; serverName?: string };
  clientIdentifier: string;
  fetchFn: typeof fetch;
}

/** Manages live multi-phone Movie Picker & 1v1 Knockout sessions. */
export class RoomManager {
  private readonly rooms = new Map<string, RoomInstance>();
  private readonly deps: RoomManagerDeps;
  private readonly maintenanceTimer: NodeJS.Timeout;

  constructor(deps: RoomManagerDeps) {
    this.deps = deps;

    this.maintenanceTimer = setInterval(() => {
      this.runRoomMaintenance();
    }, 15_000);
    this.maintenanceTimer.unref();
  }

  private roomKey(code: string): string {
    return code.trim().toUpperCase();
  }

  private generateUniqueCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      const bytes = crypto.randomBytes(6);
      for (let i = 0; i < 6; i++) {
        code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
      }
      if (!this.rooms.has(code)) return code;
    }
    return crypto.randomBytes(4).toString('hex').toUpperCase();
  }

  createRoom(options: {
    name?: string;
    slug?: string;
    pin?: string;
    hostPlexToken?: string;
    hostUsername?: string;
  }): RoomInstance {
    if (this.rooms.size >= 50) {
      const err = new Error('Too many active picker sessions; try again shortly.');
      (err as Error & { statusCode?: number }).statusCode = 429;
      throw err;
    }

    let displayCode: string;
    if (options.slug && options.slug.trim().length > 0) {
      displayCode = validateVanitySlug(options.slug);
      if (this.rooms.has(this.roomKey(displayCode))) {
        const err = new Error(`Session "/session/${displayCode}" is already active.`);
        (err as Error & { statusCode?: number }).statusCode = 409;
        throw err;
      }
    } else {
      displayCode = this.generateUniqueCode();
    }

    const key = this.roomKey(displayCode);
    const now = Date.now();
    const cleanPin = options.pin?.trim();

    const room: RoomInstance = {
      code: displayCode,
      name: options.name?.trim() || 'Movie Night Picker',
      pinHash: cleanPin ? hashPin(cleanPin) : null,
      participants: new Map(),
      kickedParticipantIds: new Set(),
      swipeMatch: null,
      hostPlexToken: options.hostPlexToken,
      hostUsername: options.hostUsername,
      createdAtMs: now,
      lastActiveAtMs: now
    };

    this.rooms.set(key, room);
    return room;
  }

  getRoom(code: string): RoomInstance | null {
    return this.rooms.get(this.roomKey(code)) ?? null;
  }

  listAdminRooms(): AdminRoomInfo[] {
    return [...this.rooms.values()].map((room) => ({
      code: room.code,
      name: room.name,
      hasPin: Boolean(room.pinHash),
      participantCount: [...room.participants.values()].filter((p) => p.isConnected).length,
      deckSize: room.swipeMatch?.deck.length ?? 0,
      matchedCount: room.swipeMatch?.matchedRatingKeys.length ?? 0,
      createdAtMs: room.createdAtMs
    }));
  }

  async closeRoom(code: string): Promise<boolean> {
    const key = this.roomKey(code);
    const room = this.rooms.get(key);
    if (!room) return false;

    for (const p of room.participants.values()) {
      for (const sock of p.sockets) {
        if (sock.readyState === 1) {
          this.sendToSocket(sock, {
            type: 'room:kicked',
            reason: 'This picker session was closed by the administrator.'
          });
          sock.close(4009, 'Session closed');
        }
      }
    }
    this.rooms.delete(key);
    return true;
  }

  getEffectivePlexClient(room: RoomInstance): PlexClient | null {
    const baseUrl = this.deps.getPlexUrl();
    if (room.hostPlexToken && baseUrl) {
      return new PlexClient({
        baseUrl,
        token: room.hostPlexToken,
        clientId: this.deps.clientIdentifier,
        fetchFn: this.deps.fetchFn
      });
    }
    return this.deps.getPlexClient();
  }

  getPublicInfo(code: string): RoomPublicInfo | null {
    const room = this.getRoom(code);
    if (!room) return null;

    const connectedCount = [...room.participants.values()].filter((p) => p.isConnected).length;
    return {
      code: room.code,
      name: room.name,
      hasPin: Boolean(room.pinHash),
      participantCount: connectedCount
    };
  }

  verifyRoomPin(room: RoomInstance, pin: string | undefined): boolean {
    if (!room.pinHash) return true;
    if (!pin) return false;
    return verifyPin(pin.trim(), room.pinHash);
  }

  isParticipantKicked(room: RoomInstance, participantId: string): boolean {
    return room.kickedParticipantIds.has(participantId);
  }

  getParticipantRole(
    room: RoomInstance,
    participantId: string,
    fallbackRole: ParticipantRole
  ): ParticipantRole {
    return room.participants.get(participantId)?.role ?? fallbackRole;
  }

  ensureParticipant(
    room: RoomInstance,
    info: { id: string; name: string; role: ParticipantRole }
  ): ParticipantEntry {
    const existing = room.participants.get(info.id);
    if (existing) {
      existing.name = info.name;
      if (info.role === 'host') existing.role = 'host';
      return existing;
    }
    const created: ParticipantEntry = {
      id: info.id,
      name: info.name,
      role: info.role,
      isConnected: false,
      sockets: new Set()
    };
    room.participants.set(info.id, created);
    return created;
  }

  attachSocket(
    room: RoomInstance,
    participant: { id: string; name: string; role: ParticipantRole },
    ws: WebSocket
  ): void {
    const entry = this.ensureParticipant(room, participant);
    const wasConnected = entry.isConnected;
    entry.sockets.add(ws);
    entry.isConnected = true;
    entry.lastDisconnectedAtMs = undefined;
    room.lastActiveAtMs = Date.now();

    if (room.swipeMatch && !room.swipeMatch.orderByParticipant.has(entry.id)) {
      room.swipeMatch.orderByParticipant.set(
        entry.id,
        shuffleCopy(room.swipeMatch.deck.map((d) => d.ratingKey))
      );
    }

    if (room.swipeMatch && !wasConnected) {
      const connectedIds = [...room.participants.values()]
        .filter((p) => p.isConnected)
        .map((p) => p.id);
      if (room.swipeMatch.status === 'finished' && !room.swipeMatch.swipedByParticipant.has(entry.id)) {
        room.swipeMatch.status = 'active';
      }
      if (connectedIds.length >= 2) {
        room.swipeMatch.matchedRatingKeys = room.swipeMatch.deck
          .filter((item) => {
            const likes = room.swipeMatch!.likesByRatingKey.get(item.ratingKey);
            return Boolean(likes && connectedIds.every((id) => likes.has(id)));
          })
          .map((item) => item.ratingKey);
      }
    }

    this.sendToSocket(ws, {
      type: 'room:snapshot',
      snapshot: this.serializeSnapshotFor(room, entry.id),
      selfParticipantId: entry.id,
      selfRole: entry.role
    });

    if (!wasConnected) {
      this.broadcast(room, {
        type: 'room:participants',
        participants: this.serializeParticipants(room)
      });
      if (room.swipeMatch) {
        this.broadcastSwipeUpdate(room);
      }
    }
  }

  detachSocket(room: RoomInstance, participantId: string, ws: WebSocket): void {
    const entry = room.participants.get(participantId);
    if (!entry) return;

    entry.sockets.delete(ws);
    if (entry.sockets.size > 0) return;

    entry.isConnected = false;
    entry.lastDisconnectedAtMs = Date.now();

    this.recomputeSwipeMatchProgress(room);
    this.reevaluateActiveKnockout(room);

    this.broadcast(room, {
      type: 'room:participants',
      participants: this.serializeParticipants(room)
    });
    if (room.swipeMatch) {
      this.broadcastSwipeUpdate(room);
    }
  }

  // ── Swipe Match & Synced 1v1 Knockout ──────────────────────────────────────

  async startSwipeMatch(
    room: RoomInstance,
    config: SwipeMatchConfig,
    actorName: string
  ): Promise<SwipeMatchInternal> {
    const plex = this.getEffectivePlexClient(room);
    if (!plex) throw new Error('Media server is not connected');

    const deck = await plex.getRandomDeckCandidates(config);
    if (deck.length === 0) {
      throw new Error('No titles matched that filter.');
    }

    const likesByRatingKey = new Map<string, Set<string>>();
    for (const item of deck) {
      likesByRatingKey.set(item.ratingKey, new Set());
    }

    const deckKeys = deck.map((d) => d.ratingKey);
    const orderByParticipant = new Map<string, string[]>();
    for (const p of room.participants.values()) {
      if (p.isConnected) {
        orderByParticipant.set(p.id, shuffleCopy(deckKeys));
      }
    }

    const session: SwipeMatchInternal = {
      id: crypto.randomUUID(),
      status: 'active',
      createdBy: actorName,
      config,
      deck,
      likesByRatingKey,
      swipedByParticipant: new Map(),
      orderByParticipant,
      matchedRatingKeys: [],
      knockout: null,
      createdAtMs: Date.now()
    };

    room.swipeMatch = session;
    this.broadcastSwipeUpdate(room);
    return session;
  }

  recordSwipeVote(
    room: RoomInstance,
    participantId: string,
    ratingKey: string,
    decision: 'yes' | 'no'
  ): { matchedMedia: MediaSummary | null } {
    const sm = room.swipeMatch;
    if (!sm || sm.status !== 'active') return { matchedMedia: null };

    const media = sm.deck.find((d) => d.ratingKey === ratingKey);
    if (!media) return { matchedMedia: null };

    let swiped = sm.swipedByParticipant.get(participantId);
    if (!swiped) {
      swiped = new Set();
      sm.swipedByParticipant.set(participantId, swiped);
    }
    swiped.add(ratingKey);

    const likes = sm.likesByRatingKey.get(ratingKey) ?? new Set<string>();
    sm.likesByRatingKey.set(ratingKey, likes);
    if (decision === 'yes') {
      likes.add(participantId);
    } else {
      likes.delete(participantId);
    }

    const connectedIds = [...room.participants.values()]
      .filter((p) => p.isConnected)
      .map((p) => p.id);
    const requiredIds = connectedIds.length > 0 ? connectedIds : [participantId];

    let matchedMedia: MediaSummary | null = null;
    const isUnanimous =
      connectedIds.length >= 2 && requiredIds.every((id) => likes.has(id));
    if (isUnanimous && !sm.matchedRatingKeys.includes(ratingKey)) {
      sm.matchedRatingKeys.push(ratingKey);
      matchedMedia = media;
      this.broadcast(room, { type: 'swipe:match', media });
    }

    const everyoneFinished = requiredIds.every(
      (id) => (sm.swipedByParticipant.get(id)?.size ?? 0) >= sm.deck.length
    );
    if (everyoneFinished) {
      sm.status = 'finished';
    }

    this.broadcastSwipeUpdate(room);
    return { matchedMedia };
  }

  closeSwipeMatch(room: RoomInstance): void {
    room.swipeMatch = null;
    this.broadcastSwipeUpdate(room);
  }

  private recomputeSwipeMatchProgress(room: RoomInstance): void {
    const sm = room.swipeMatch;
    if (!sm) return;

    const connectedIds = [...room.participants.values()]
      .filter((p) => p.isConnected)
      .map((p) => p.id);

    if (connectedIds.length >= 2) {
      sm.matchedRatingKeys = sm.deck
        .filter((item) => {
          const likes = sm.likesByRatingKey.get(item.ratingKey);
          return Boolean(likes && connectedIds.every((id) => likes.has(id)));
        })
        .map((item) => item.ratingKey);
    }

    const everyoneFinished =
      connectedIds.length > 0 &&
      connectedIds.every((id) => (sm.swipedByParticipant.get(id)?.size ?? 0) >= sm.deck.length);
    sm.status = everyoneFinished ? 'finished' : 'active';
  }

  private reevaluateActiveKnockout(room: RoomInstance): void {
    const sm = room.swipeMatch;
    const ko = sm?.knockout;
    if (!sm || !ko || ko.champion || ko.currentMatchIndex >= ko.matchups.length) {
      return;
    }

    const connectedIds = [...room.participants.values()]
      .filter((p) => p.isConnected)
      .map((p) => p.id);
    if (connectedIds.length === 0) return;

    const activeMatch = ko.matchups[ko.currentMatchIndex];
    const leftKey = activeMatch.left.ratingKey;
    const rightKey = activeMatch.right.ratingKey;

    let leftVotes = 0;
    let rightVotes = 0;
    for (const id of connectedIds) {
      const vote = ko.votesByParticipantId[id];
      if (vote === leftKey) leftVotes += 1;
      else if (vote === rightKey) rightVotes += 1;
    }

    const totalVotes = leftVotes + rightVotes;
    const majorityCount = Math.floor(connectedIds.length / 2) + 1;

    let winnerKey: string | null = null;
    if (
      leftVotes >= majorityCount ||
      (totalVotes >= connectedIds.length && leftVotes > rightVotes)
    ) {
      winnerKey = leftKey;
    } else if (
      rightVotes >= majorityCount ||
      (totalVotes >= connectedIds.length && rightVotes > leftVotes)
    ) {
      winnerKey = rightKey;
    }

    if (winnerKey) {
      const nextBracket = advanceKnockoutBracket(ko, winnerKey);
      sm.knockout = {
        ...nextBracket,
        votesByParticipantId: {},
        tied: false,
        lastTieBreakMessage: null,
        lastCoinFlip: null
      };
    } else {
      sm.knockout = {
        ...ko,
        tied: totalVotes >= connectedIds.length && leftVotes === rightVotes
      };
    }
  }

  private getKnockoutCandidates(sm: SwipeMatchInternal): MediaSummary[] {
    const byKey = new Map(sm.deck.map((item) => [item.ratingKey, item]));
    const matched = sm.matchedRatingKeys
      .map((key) => byKey.get(key))
      .filter((item): item is MediaSummary => Boolean(item));
    if (matched.length >= 2) {
      return matched;
    }

    const matchSet = new Set(sm.matchedRatingKeys);
    const partial = sm.deck
      .filter((item) => !matchSet.has(item.ratingKey))
      .map((item) => ({
        item,
        likes: sm.likesByRatingKey.get(item.ratingKey)?.size ?? 0
      }))
      .filter((entry) => entry.likes > 0)
      .sort((a, b) => b.likes - a.likes)
      .slice(0, 8)
      .map((entry) => entry.item);

    return partial.length >= 2 ? partial : [];
  }

  startSwipeKnockout(room: RoomInstance, actorName: string): SwipeKnockoutState {
    const sm = room.swipeMatch;
    if (!sm) {
      throw new Error('No active swipe deck in this session.');
    }

    const connectedIds = [...room.participants.values()]
      .filter((p) => p.isConnected)
      .map((p) => p.id);
    const unfinishedCount = connectedIds.filter(
      (id) => (sm.swipedByParticipant.get(id)?.size ?? 0) < sm.deck.length
    ).length;
    if (unfinishedCount > 0) {
      throw new Error('Waiting for everyone to finish swiping before starting 1v1 Knockout.');
    }

    const candidates = this.getKnockoutCandidates(sm);
    if (candidates.length < 2) {
      throw new Error('Need at least 2 matched or liked titles to start a 1v1 Knockout.');
    }

    const bracket = createKnockoutBracket(candidates);
    const knockout: SwipeKnockoutState = {
      ...bracket,
      votesByParticipantId: {},
      tied: false,
      lastTieBreakMessage: null,
      lastCoinFlip: null
    };
    sm.knockout = knockout;
    this.broadcast(room, {
      type: 'room:notice',
      level: 'info',
      message: `${actorName} started the 1v1 Knockout (${candidates.length} contenders)!`
    });
    this.broadcastSwipeUpdate(room);
    return knockout;
  }

  voteSwipeKnockout(
    room: RoomInstance,
    participantId: string,
    ratingKey: string
  ): SwipeKnockoutState | null {
    const sm = room.swipeMatch;
    const ko = sm?.knockout;
    if (!sm || !ko || ko.champion || ko.currentMatchIndex >= ko.matchups.length) {
      return null;
    }

    const activeMatch = ko.matchups[ko.currentMatchIndex];
    const leftKey = activeMatch.left.ratingKey;
    const rightKey = activeMatch.right.ratingKey;
    if (ratingKey !== leftKey && ratingKey !== rightKey) {
      return null;
    }

    const votesByParticipantId: Record<string, string> = {
      ...ko.votesByParticipantId,
      [participantId]: ratingKey
    };

    const connectedIds = [...room.participants.values()]
      .filter((p) => p.isConnected)
      .map((p) => p.id);
    const requiredIds = connectedIds.length > 0 ? connectedIds : [participantId];

    let leftVotes = 0;
    let rightVotes = 0;
    for (const id of requiredIds) {
      const vote = votesByParticipantId[id];
      if (vote === leftKey) leftVotes += 1;
      else if (vote === rightKey) rightVotes += 1;
    }

    const totalVotes = leftVotes + rightVotes;
    const majorityCount = Math.floor(requiredIds.length / 2) + 1;

    let winnerKey: string | null = null;
    if (
      leftVotes >= majorityCount ||
      (totalVotes >= requiredIds.length && leftVotes > rightVotes)
    ) {
      winnerKey = leftKey;
    } else if (
      rightVotes >= majorityCount ||
      (totalVotes >= requiredIds.length && rightVotes > leftVotes)
    ) {
      winnerKey = rightKey;
    }

    if (winnerKey) {
      const nextBracket = advanceKnockoutBracket(ko, winnerKey);
      sm.knockout = {
        ...nextBracket,
        votesByParticipantId: {},
        tied: false,
        lastTieBreakMessage: null,
        lastCoinFlip: null
      };
    } else {
      sm.knockout = {
        ...ko,
        votesByParticipantId,
        tied: totalVotes >= requiredIds.length && leftVotes === rightVotes
      };
    }

    this.broadcastSwipeUpdate(room);
    return sm.knockout;
  }

  resolveSwipeKnockoutTie(
    room: RoomInstance,
    actorName: string,
    mode: 'coinflip' | 'pick',
    ratingKey?: string
  ): SwipeKnockoutState | null {
    const sm = room.swipeMatch;
    const ko = sm?.knockout;
    if (!sm || !ko || !ko.tied || ko.champion || ko.currentMatchIndex >= ko.matchups.length) {
      return null;
    }

    const activeMatch = ko.matchups[ko.currentMatchIndex];
    const winner =
      mode === 'pick' &&
      (ratingKey === activeMatch.left.ratingKey || ratingKey === activeMatch.right.ratingKey)
        ? ratingKey === activeMatch.left.ratingKey
          ? activeMatch.left
          : activeMatch.right
        : Math.random() < 0.5
          ? activeMatch.left
          : activeMatch.right;

    const nextBracket = advanceKnockoutBracket(ko, winner.ratingKey);
    const lastTieBreakMessage =
      mode === 'coinflip'
        ? `Coin flip picked "${winner.title}"!`
        : `${actorName} broke the tie with "${winner.title}"!`;

    const lastCoinFlip: KnockoutCoinFlip | null =
      mode === 'coinflip'
        ? {
            id: crypto.randomUUID(),
            leftTitle: activeMatch.left.title,
            rightTitle: activeMatch.right.title,
            leftThumb: activeMatch.left.thumb,
            rightThumb: activeMatch.right.thumb,
            winnerSide: winner.ratingKey === activeMatch.left.ratingKey ? 'left' : 'right',
            winnerTitle: winner.title,
            triggeredBy: actorName,
            createdAtMs: Date.now()
          }
        : null;

    sm.knockout = {
      ...nextBracket,
      votesByParticipantId: {},
      tied: false,
      lastTieBreakMessage,
      lastCoinFlip
    };

    this.broadcastSwipeUpdate(room);
    return sm.knockout;
  }

  private serializeSwipeMatch(sm: SwipeMatchInternal | null): SwipeMatchState | null {
    if (!sm) return null;
    const likesByRatingKey: Record<string, string[]> = {};
    for (const [k, set] of sm.likesByRatingKey.entries()) {
      likesByRatingKey[k] = [...set];
    }
    const progressByParticipantId: Record<string, number> = {};
    for (const [pid, set] of sm.swipedByParticipant.entries()) {
      progressByParticipantId[pid] = set.size;
    }
    return {
      id: sm.id,
      status: sm.status,
      createdBy: sm.createdBy,
      config: sm.config,
      deck: sm.deck,
      likesByRatingKey,
      progressByParticipantId,
      matchedRatingKeys: [...sm.matchedRatingKeys],
      knockout: sm.knockout,
      createdAtMs: sm.createdAtMs
    };
  }

  private broadcastSwipeUpdate(room: RoomInstance): void {
    const state = this.serializeSwipeMatch(room.swipeMatch);
    for (const p of room.participants.values()) {
      if (!p.isConnected) continue;
      const order = room.swipeMatch?.orderByParticipant.get(p.id);
      const swiped = room.swipeMatch?.swipedByParticipant.get(p.id);
      for (const sock of p.sockets) {
        this.sendToSocket(sock, {
          type: 'swipe:updated',
          swipeMatch: state,
          selfSwipeOrder: order,
          selfSwipedKeys: swiped ? [...swiped] : undefined
        });
      }
    }
  }

  // ── Moderation & Artwork Guard ─────────────────────────────────────────────

  kickParticipant(room: RoomInstance, actorId: string, targetId: string): boolean {
    if (actorId === targetId) return false;
    const target = room.participants.get(targetId);
    if (!target) return false;

    room.kickedParticipantIds.add(targetId);
    target.isConnected = false;

    for (const sock of target.sockets) {
      if (sock.readyState === 1) {
        this.sendToSocket(sock, {
          type: 'room:kicked',
          reason: 'You were removed from this picker session by the host.'
        });
        sock.close(4008, 'Kicked by host');
      }
    }
    target.sockets.clear();

    this.recomputeSwipeMatchProgress(room);
    this.reevaluateActiveKnockout(room);

    this.broadcast(room, {
      type: 'room:participants',
      participants: this.serializeParticipants(room)
    });
    this.broadcast(room, {
      type: 'room:notice',
      level: 'warning',
      message: `${target.name} was removed from the session.`
    });
    if (room.swipeMatch) {
      this.broadcastSwipeUpdate(room);
    }
    return true;
  }

  isArtworkAllowedForRoom(room: RoomInstance, artworkPath: string): boolean {
    if (!artworkPath.startsWith('/')) return false;
    if (!room.swipeMatch) return false;
    for (const item of room.swipeMatch.deck) {
      if (item.thumb === artworkPath || item.art === artworkPath) {
        return true;
      }
    }
    return false;
  }

  serializeParticipants(room: RoomInstance): Participant[] {
    return [...room.participants.values()]
      .filter((p) => p.isConnected)
      .map((p) => ({
        id: p.id,
        name: p.name,
        role: p.role,
        isConnected: p.isConnected
      }));
  }

  serializeSnapshotFor(room: RoomInstance, participantId?: string): RoomSnapshot {
    const meta = this.deps.getServerMeta?.() ?? {};
    return {
      code: room.code,
      name: room.name,
      hasPin: Boolean(room.pinHash),
      serverMachineId: meta.serverMachineId,
      serverName: meta.serverName,
      participants: this.serializeParticipants(room),
      swipeMatch: this.serializeSwipeMatch(room.swipeMatch),
      selfSwipeOrder: participantId
        ? room.swipeMatch?.orderByParticipant.get(participantId)
        : undefined,
      selfSwipedKeys:
        participantId && room.swipeMatch?.swipedByParticipant.get(participantId)
          ? [...room.swipeMatch.swipedByParticipant.get(participantId)!]
          : undefined
    };
  }

  sendToSocket(ws: WebSocket, event: ServerEvent): void {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify(event));
    }
  }

  broadcast(room: RoomInstance, event: ServerEvent): void {
    const payload = JSON.stringify(event);
    for (const participant of room.participants.values()) {
      for (const sock of participant.sockets) {
        if (sock.readyState === 1) {
          sock.send(payload);
        }
      }
    }
  }

  private runRoomMaintenance(): void {
    const now = Date.now();
    for (const [key, room] of this.rooms.entries()) {
      const anyConnected = [...room.participants.values()].some((p) => p.isConnected);
      if (anyConnected) {
        room.lastActiveAtMs = now;
      }

      for (const [pid, p] of room.participants.entries()) {
        if (!p.isConnected && p.lastDisconnectedAtMs && now - p.lastDisconnectedAtMs > 5 * 60_000) {
          room.participants.delete(pid);
        }
      }

      if (!anyConnected && now - room.lastActiveAtMs > 30 * 60_000) {
        this.rooms.delete(key);
      }
    }
  }

  async shutdown(): Promise<void> {
    clearInterval(this.maintenanceTimer);
    this.rooms.clear();
  }
}
