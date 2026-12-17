import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { validateHttpUrl } from '../auth/tokens.js';
import { PlexClient } from '../plex/client.js';
import { getHostAuthSession, type AppContext } from '../context.js';

const UpdateAdminSettingsBody = z.object({
  plexUrl: z.string().url().optional(),
  allowPlexFriends: z.boolean().optional()
});

export function registerAdminRoutes(app: FastifyInstance, ctx: AppContext): void {
  const requireAdmin = async (req: FastifyRequest, reply: FastifyReply) => {
    const user = getHostAuthSession(req, ctx);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required' });
    }
    if (user.role !== 'admin') {
      return reply.status(403).send({ error: 'Server owner admin privileges required' });
    }
    return user;
  };

  app.get('/api/admin/overview', async (req, reply) => {
    const admin = await requireAdmin(req, reply);
    if (!admin) return;

    const owner = ctx.storage.getOwnerAuth(ctx.config.plexUrl);
    const settings = ctx.storage.getSettings();

    return {
      settings: {
        plexUrl: ctx.getPlexUrl(),
        serverName: owner?.serverName || 'Media Server',
        allowPlexFriends: settings.allowPlexFriends
      },
      rooms: ctx.roomManager.listAdminRooms()
    };
  });

  app.patch('/api/admin/settings', async (req, reply) => {
    const admin = await requireAdmin(req, reply);
    if (!admin) return;

    const parsed = UpdateAdminSettingsBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid settings payload' });
    }

    if (parsed.data.plexUrl) {
      const cleanUrl = validateHttpUrl(parsed.data.plexUrl);
      if (!cleanUrl) {
        return reply.status(400).send({ error: 'Media server URL must use http:// or https://' });
      }
      const owner = ctx.storage.getOwnerAuth(ctx.config.plexUrl);
      if (owner && cleanUrl !== ctx.getPlexUrl()) {
        const probe = new PlexClient({
          baseUrl: cleanUrl,
          token: owner.plexToken,
          clientId: ctx.config.clientIdentifier,
          fetchFn: ctx.fetchFn
        });
        const health = await probe.checkHealth();
        if (!health.ok) {
          return reply.status(400).send({
            error: 'Could not reach a media server at that URL'
          });
        }
        if (
          owner.serverMachineId &&
          health.machineIdentifier &&
          health.machineIdentifier !== owner.serverMachineId
        ) {
          return reply.status(400).send({
            error: 'Target URL belongs to a different media server identity'
          });
        }
        ctx.storage.setOwnerAuth({
          ...owner,
          plexUrl: cleanUrl,
          updatedAtMs: Date.now()
        });
        ctx.refreshPlexClient();
      }
    }

    const updated = ctx.storage.updateSettings({
      ...(typeof parsed.data.allowPlexFriends === 'boolean'
        ? { allowPlexFriends: parsed.data.allowPlexFriends }
        : {})
    });

    return { ok: true, settings: updated, plexUrl: ctx.getPlexUrl() };
  });

  app.delete<{ Params: { code: string } }>('/api/admin/rooms/:code', async (req, reply) => {
    const admin = await requireAdmin(req, reply);
    if (!admin) return;

    const closed = await ctx.roomManager.closeRoom(req.params.code);
    if (!closed) {
      return reply.status(404).send({ error: 'Session not found' });
    }
    return { ok: true };
  });
}
