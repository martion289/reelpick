import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { SwipeMatchConfigSchema } from '@reelpick/shared';
import { GUEST_COOKIE_NAME, signSessionToken } from '../auth/tokens.js';
import {
  getGuestSession,
  getHostAuthSession,
  resolveRoomParticipant,
  type AppContext
} from '../context.js';

const CreateRoomBody = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  slug: z.string().trim().max(40).optional(),
  pin: z.string().trim().max(24).optional(),
  autoStartSwipe: SwipeMatchConfigSchema.optional()
});

const JoinRoomBody = z.object({
  name: z.string().trim().min(1).max(40),
  pin: z.string().trim().max(24).optional(),
  forceGuestSeat: z.boolean().optional()
});

export function registerRoomRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post(
    '/api/rooms',
    {
      config: {
        rateLimit: {
          max: ctx.config.nodeEnv === 'test' ? 1000 : 30,
          timeWindow: '1 minute'
        }
      }
    },
    async (req, reply) => {
    const host = getHostAuthSession(req, ctx);
    if (!host) {
      const guest = getGuestSession(req, ctx);
      return reply
        .status(guest ? 403 : 401)
        .send({ error: 'Only a signed-in host can create picker sessions' });
    }

    const parsed = CreateRoomBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid session options' });
    }

    try {
      const room = ctx.roomManager.createRoom({
        name: parsed.data.name,
        slug: parsed.data.slug,
        pin: parsed.data.pin,
        hostPlexToken: host.plexToken,
        hostUsername: host.username
      });

      if (parsed.data.autoStartSwipe) {
        await ctx.roomManager.startSwipeMatch(room, parsed.data.autoStartSwipe, host.username);
      }

      return reply.status(201).send({
        code: room.code,
        name: room.name,
        hasPin: Boolean(room.pinHash)
      });
    } catch (err) {
      const status = (err as Error & { statusCode?: number }).statusCode ?? 400;
      return reply.status(status).send({
        error: err instanceof Error ? err.message : 'Unable to create session'
      });
    }
  });

  app.get<{ Params: { code: string } }>('/api/rooms/:code/info', async (req, reply) => {
    const info = ctx.roomManager.getPublicInfo(req.params.code);
    if (!info) {
      return reply.status(404).send({ error: 'Session not found' });
    }

    const participant = resolveRoomParticipant(req, ctx, info.code);
    const room = ctx.roomManager.getRoom(info.code);
    const effectiveRole =
      participant && room
        ? ctx.roomManager.getParticipantRole(room, participant.id, participant.role)
        : undefined;

    const host = getHostAuthSession(req, ctx);
    const hostEntry =
      host && room ? room.participants.get(`host-${host.plexUserId}`) : undefined;
    const hostAlreadyConnected = Boolean(
      host && hostEntry?.isConnected && participant?.role === 'host'
    );

    return {
      ...info,
      hasAccess: Boolean(participant),
      selfRole: effectiveRole,
      selfName: participant?.name,
      hostAlreadyConnected
    };
  });

  app.post<{ Params: { code: string } }>('/api/rooms/:code/join', async (req, reply) => {
    const room = ctx.roomManager.getRoom(req.params.code);
    if (!room) {
      return reply.status(404).send({ error: 'Session not found' });
    }

    const parsed = JoinRoomBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Please enter a valid display name (1–40 chars)' });
    }

    const isSeatJoin = Boolean(parsed.data.forceGuestSeat);
    if (!isSeatJoin) {
      const host = getHostAuthSession(req, ctx);
      if (host) {
        return {
          joined: true,
          role: 'host' as const,
          participantId: `host-${host.plexUserId}`,
          name: host.username,
          roomCode: room.code
        };
      }
    }

    if (ctx.pinLimiter.isBlocked(req.ip, room.code)) {
      return reply.status(429).send({
        error: 'Too many incorrect PIN attempts. Please wait a few minutes and try again.'
      });
    }

    if (!ctx.roomManager.verifyRoomPin(room, parsed.data.pin)) {
      ctx.pinLimiter.recordFailure(req.ip, room.code);
      return reply.status(401).send({ error: 'Incorrect session PIN' });
    }

    ctx.pinLimiter.clear(req.ip, room.code);

    const existingGuest = getGuestSession(req, ctx);
    const participantId =
      existingGuest && existingGuest.roomCode.toUpperCase() === room.code.toUpperCase()
        ? existingGuest.participantId
        : crypto.randomUUID();

    if (ctx.roomManager.isParticipantKicked(room, participantId)) {
      return reply.status(403).send({ error: 'You were removed from this session by the host' });
    }

    const guestToken = signSessionToken(
      {
        kind: 'guest',
        roomCode: room.code,
        participantId,
        name: parsed.data.name,
        ...(isSeatJoin ? { isSeat: true } : {}),
        exp: Date.now() + 24 * 60 * 60_000
      },
      ctx.config.appSecret
    );

    reply.setCookie(GUEST_COOKIE_NAME, guestToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: ctx.config.isHttps,
      path: '/',
      maxAge: 24 * 60 * 60
    });

    return {
      joined: true,
      role: 'guest' as const,
      participantId,
      name: parsed.data.name,
      roomCode: room.code,
      guestToken
    };
  });

  app.get<{
    Params: { code: string };
    Querystring: { path?: string; w?: string; h?: string };
  }>('/api/rooms/:code/artwork', async (req, reply) => {
    const room = ctx.roomManager.getRoom(req.params.code);
    if (!room) {
      return reply.status(404).send({ error: 'Session not found' });
    }

    const artPath = req.query.path;
    if (!artPath || !artPath.startsWith('/')) {
      return reply.status(400).send({ error: 'Invalid artwork path' });
    }

    const participant = resolveRoomParticipant(req, ctx, room.code);
    if (!participant || !ctx.roomManager.isArtworkAllowedForRoom(room, artPath)) {
      return reply.status(403).send({ error: 'Artwork path not authorized for this session' });
    }

    const plex = ctx.roomManager.getEffectivePlexClient(room);
    if (!plex) {
      return reply.status(503).send({ error: 'Media server unavailable' });
    }

    const w = Math.min(1920, Math.max(80, Number(req.query.w ?? 500) || 500));
    const h = Math.min(1080, Math.max(80, Number(req.query.h ?? 750) || 750));
    const img = await plex.fetchArtwork(artPath, w, h);
    if (!img) {
      return reply.status(404).send({ error: 'Artwork not found' });
    }

    const isVersionedThumb = /\/(?:thumb|art)\/\d+/.test(artPath);
    reply.header('Content-Type', img.contentType);
    reply.header(
      'Cache-Control',
      isVersionedThumb ? 'private, max-age=86400, immutable' : 'private, max-age=3600'
    );
    return reply.send(img.buffer);
  });
}
