import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { SoloDeckCategorySchema } from '@reelpick/shared';
import { getGuestSession, getHostAuthSession, type AppContext } from '../context.js';
import { PlexClient } from '../plex/client.js';

export function registerPlexRoutes(app: FastifyInstance, ctx: AppContext): void {
  const requireHostPlex = async (
    req: FastifyRequest,
    reply: FastifyReply
  ): Promise<PlexClient | undefined> => {
    const host = getHostAuthSession(req, ctx);
    if (!host) {
      const guest = getGuestSession(req, ctx);
      if (guest) {
        reply.status(403).send({ error: 'Guests cannot browse media libraries' });
        return undefined;
      }
      reply.status(401).send({ error: 'Host sign-in required' });
      return undefined;
    }

    const baseUrl = ctx.getPlexUrl();
    if (!baseUrl) {
      reply.status(503).send({ error: 'Media server URL not configured' });
      return undefined;
    }

    return new PlexClient({
      baseUrl,
      token: host.plexToken,
      clientId: ctx.config.clientIdentifier,
      fetchFn: ctx.fetchFn
    });
  };

  app.get('/api/plex/libraries', async (req, reply) => {
    const plex = await requireHostPlex(req, reply);
    if (!plex) return;
    return { sections: await plex.getLibraries() };
  });

  app.get<{ Querystring: { filter?: string } }>('/api/plex/genres', async (req, reply) => {
    const plex = await requireHostPlex(req, reply);
    if (!plex) return;
    return { genres: await plex.getGenres(req.query.filter || 'movie') };
  });

  app.get<{
    Querystring: {
      category?: string;
      filter?: string;
      genre?: string;
      unwatchedOnly?: string;
      count?: string;
    };
  }>('/api/plex/discover', async (req, reply) => {
    const plex = await requireHostPlex(req, reply);
    if (!plex) return;

    const rawCategory = req.query.category || 'unwatched';
    const parsedCategory = SoloDeckCategorySchema.safeParse(rawCategory);
    if (!parsedCategory.success) {
      return reply.status(400).send({ error: 'Invalid discovery category' });
    }

    const deckSize = Math.min(50, Math.max(4, Number(req.query.count ?? 20) || 20));
    const unwatchedOnly =
      req.query.unwatchedOnly === '1' || req.query.unwatchedOnly === 'true';

    const items = await plex.getCuratedDeckCandidates({
      category: parsedCategory.data,
      libraryFilter: req.query.filter || 'movie',
      genre: req.query.genre || null,
      unwatchedOnly,
      deckSize
    });

    const owner = ctx.storage.getOwnerAuth(ctx.config.plexUrl);
    return {
      items,
      serverMachineId: owner?.serverMachineId,
      serverName: owner?.serverName
    };
  });

  app.get<{ Querystring: { path?: string; w?: string; h?: string } }>(
    '/api/plex/artwork',
    async (req, reply) => {
      const plex = await requireHostPlex(req, reply);
      if (!plex) return;
      const artPath = req.query.path;
      if (!artPath || !artPath.startsWith('/')) {
        return reply.status(400).send({ error: 'Invalid artwork path' });
      }
      const w = Math.min(1920, Math.max(80, Number(req.query.w ?? 500) || 500));
      const h = Math.min(1080, Math.max(80, Number(req.query.h ?? 750) || 750));

      const img = await plex.fetchArtwork(artPath, w, h);
      if (!img) return reply.status(404).send({ error: 'Artwork not found' });

      const isVersionedThumb = /\/(?:thumb|art)\/\d+/.test(artPath);
      reply.header('Content-Type', img.contentType);
      reply.header(
        'Cache-Control',
        isVersionedThumb ? 'private, max-age=86400, immutable' : 'private, max-age=3600'
      );
      return reply.send(img.buffer);
    }
  );
}
