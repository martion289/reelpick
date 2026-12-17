import type { FastifyRequest } from 'fastify';
import type { ParticipantRole, UserRole } from '@reelpick/shared';
import type { AppConfig } from './config.js';
import type { StateStorage } from './storage.js';
import {
  GUEST_COOKIE_NAME,
  HOST_COOKIE_NAME,
  LEGACY_HOST_COOKIE_NAME,
  PinRateLimiter,
  verifySessionToken,
  type GuestSessionPayload,
  type HostSessionPayload
} from './auth/tokens.js';
import type { PlexClient } from './plex/client.js';
import type { RoomManager } from './rooms/roomManager.js';

export interface PendingSetupSession {
  plexToken: string;
  plexUserId: number;
  username: string;
  email?: string;
  thumb?: string;
  createdAtMs: number;
}

export interface AppContext {
  config: AppConfig;
  storage: StateStorage;
  getPlexUrl: () => string;
  getPlexClient: () => PlexClient | null;
  refreshPlexClient: () => void;
  roomManager: RoomManager;
  pinLimiter: PinRateLimiter;
  pendingSetups: Map<string, PendingSetupSession>;
  fetchFn: typeof fetch;
}

export interface AuthenticatedPlexUser {
  role: UserRole;
  plexUserId: number;
  username: string;
  email?: string;
  thumb?: string;
  plexToken: string;
  serverName: string;
}

export function getHostAuthSession(
  req: FastifyRequest,
  ctx: AppContext
): AuthenticatedPlexUser | null {
  const token =
    req.cookies?.[HOST_COOKIE_NAME] || req.cookies?.[LEGACY_HOST_COOKIE_NAME];
  const payload = verifySessionToken<HostSessionPayload>(token, ctx.config.appSecret, 'host');
  if (!payload) return null;

  const owner = ctx.storage.getOwnerAuth(ctx.config.plexUrl);
  if (owner && owner.plexUserId === payload.plexUserId) {
    return {
      role: 'admin',
      plexUserId: owner.plexUserId,
      username: owner.username,
      email: owner.email,
      thumb: owner.thumb,
      plexToken: owner.plexToken,
      serverName: owner.serverName
    };
  }

  const settings = ctx.storage.getSettings();
  if (payload.role === 'friend' && settings.allowPlexFriends) {
    const friend = ctx.storage.getFriendAuth(payload.plexUserId);
    if (friend) {
      return {
        role: 'friend',
        plexUserId: friend.plexUserId,
        username: friend.username,
        email: friend.email,
        thumb: friend.thumb,
        plexToken: friend.plexToken,
        serverName: owner?.serverName ?? 'Media Server'
      };
    }
  }

  return null;
}

export function getGuestSession(
  req: FastifyRequest,
  ctx: AppContext
): GuestSessionPayload | null {
  const headerGuest = req.headers['x-reelpick-guest-token'];
  const q = req.query as Record<string, string | undefined> | undefined;
  const queryGuest = q?.guestToken;

  const token =
    (typeof headerGuest === 'string' ? headerGuest : undefined) ||
    queryGuest ||
    req.cookies?.[GUEST_COOKIE_NAME];
  return verifySessionToken<GuestSessionPayload>(token, ctx.config.appSecret, 'guest');
}

export function resolveRoomParticipant(
  req: FastifyRequest,
  ctx: AppContext,
  roomCode: string
): { id: string; name: string; role: ParticipantRole } | null {
  const guest = getGuestSession(req, ctx);
  const host = getHostAuthSession(req, ctx);

  // Explicit single-account 2nd-device seat takes priority over shared host cookie
  if (
    guest &&
    guest.roomCode.toUpperCase() === roomCode.trim().toUpperCase() &&
    guest.isSeat
  ) {
    return {
      id: guest.participantId,
      name: guest.name,
      role: 'guest'
    };
  }

  if (host) {
    return {
      id: `host-${host.plexUserId}`,
      name: host.username,
      role: 'host'
    };
  }

  if (guest && guest.roomCode.toUpperCase() === roomCode.trim().toUpperCase()) {
    return {
      id: guest.participantId,
      name: guest.name,
      role: 'guest'
    };
  }

  return null;
}
