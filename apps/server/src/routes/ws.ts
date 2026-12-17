import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { ClientEventSchema, type ServerEvent } from '@reelpick/shared';
import { isAllowedWsOrigin } from '../auth/tokens.js';
import { resolveRoomParticipant, type AppContext } from '../context.js';

export function registerWsRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get<{ Querystring: { room?: string; guestToken?: string } }>(
    '/ws',
    { websocket: true },
    (socket: WebSocket, req) => {
      if (!isAllowedWsOrigin(req.headers.origin, ctx.config.publicUrl, req.headers.host)) {
        socket.close(4003, 'Untrusted WebSocket origin');
        return;
      }

      const code = (req.query.room ?? '').trim();
      const room = code ? ctx.roomManager.getRoom(code) : null;
      if (!room) {
        socket.close(4004, 'Session not found');
        return;
      }

      const participant = resolveRoomParticipant(req, ctx, room.code);
      if (!participant) {
        socket.close(4003, 'Authentication required for this session');
        return;
      }

      if (ctx.roomManager.isParticipantKicked(room, participant.id)) {
        socket.close(4008, 'You were removed from this session');
        return;
      }

      ctx.roomManager.attachSocket(room, participant, socket);

      const sendError = (errCode: string, message: string) => {
        const evt: ServerEvent = { type: 'error', code: errCode, message };
        ctx.roomManager.sendToSocket(socket, evt);
      };

      const currentRole = () =>
        ctx.roomManager.getParticipantRole(room, participant.id, participant.role);

      socket.on('message', async (rawData: Buffer | string) => {
        let parsedJson: unknown;
        try {
          const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
          parsedJson = JSON.parse(text);
        } catch {
          sendError('BAD_JSON', 'Invalid JSON message');
          return;
        }

        const parsed = ClientEventSchema.safeParse(parsedJson);
        if (!parsed.success) {
          sendError('BAD_EVENT', 'Invalid event payload');
          return;
        }

        const event = parsed.data;
        const role = currentRole();
        room.lastActiveAtMs = Date.now();

        switch (event.type) {
          case 'room:kick': {
            if (role !== 'host') {
              sendError('FORBIDDEN', 'Only the host can remove participants');
              break;
            }
            ctx.roomManager.kickParticipant(room, participant.id, event.participantId);
            break;
          }

          case 'swipe:start': {
            if (role !== 'host') {
              sendError('FORBIDDEN', 'Only the host can start a new swipe deck');
              break;
            }
            try {
              await ctx.roomManager.startSwipeMatch(room, event.config, participant.name);
            } catch (err) {
              sendError(
                'SWIPE_ERROR',
                err instanceof Error ? err.message : 'Failed to create swipe deck'
              );
            }
            break;
          }

          case 'swipe:vote': {
            ctx.roomManager.recordSwipeVote(room, participant.id, event.ratingKey, event.decision);
            break;
          }

          case 'swipe:close': {
            if (role !== 'host') {
              sendError('FORBIDDEN', 'Only the host can clear the active deck');
              break;
            }
            ctx.roomManager.closeSwipeMatch(room);
            break;
          }

          case 'swipe:knockoutStart': {
            try {
              ctx.roomManager.startSwipeKnockout(room, participant.name);
            } catch (err) {
              sendError(
                'SWIPE_ERROR',
                err instanceof Error ? err.message : 'Failed to start 1v1 Knockout'
              );
            }
            break;
          }

          case 'swipe:knockoutVote': {
            ctx.roomManager.voteSwipeKnockout(room, participant.id, event.ratingKey);
            break;
          }

          case 'swipe:knockoutTieBreak': {
            if (event.mode === 'pick' && role !== 'host') {
              sendError('FORBIDDEN', 'Only the host can manually pick a tie-breaker winner');
              break;
            }
            ctx.roomManager.resolveSwipeKnockoutTie(
              room,
              participant.name,
              event.mode,
              event.ratingKey
            );
            break;
          }
        }
      });

      socket.on('close', () => {
        ctx.roomManager.detachSocket(room, participant.id, socket);
      });
    }
  );
}
