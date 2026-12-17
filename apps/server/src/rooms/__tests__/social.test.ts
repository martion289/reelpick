import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import type { MediaSummary, ServerEvent } from '@reelpick/shared';
import { PlexClient } from '../../plex/client.js';
import { RoomManager, validateVanitySlug } from '../roomManager.js';

function createMockSocket() {
  const sent: ServerEvent[] = [];
  let closedCode: number | undefined;
  const ws = {
    readyState: 1,
    send: (raw: string) => {
      sent.push(JSON.parse(raw) as ServerEvent);
    },
    close: (code?: number) => {
      closedCode = code;
      (ws as { readyState: number }).readyState = 3;
    }
  } as unknown as WebSocket;

  return {
    ws,
    sent,
    getClosedCode: () => closedCode
  };
}

function createMockPlex() {
  const deckMovies: MediaSummary[] = [
    { ratingKey: '101', type: 'movie', title: 'Movie One', durationMs: 6000000, year: 2021 },
    { ratingKey: '102', type: 'show', title: 'Show Two', durationMs: 0, year: 2023, childCount: 2 },
    { ratingKey: '103', type: 'movie', title: 'Movie Three', durationMs: 5400000, year: 2019 }
  ];

  const fetchFn = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.endsWith('/library/sections')) {
      return new Response(
        JSON.stringify({
          MediaContainer: {
            Directory: [
              { key: '1', title: 'Movies', type: 'movie' },
              { key: '2', title: 'TV Shows', type: 'show' }
            ]
          }
        }),
        { status: 200 }
      );
    }
    if (url.includes('/library/sections/1/all')) {
      return new Response(
        JSON.stringify({ MediaContainer: { Metadata: [deckMovies[0], deckMovies[2]] } }),
        { status: 200 }
      );
    }
    if (url.includes('/library/sections/2/all')) {
      return new Response(
        JSON.stringify({ MediaContainer: { Metadata: [deckMovies[1]] } }),
        { status: 200 }
      );
    }
    return new Response('{}', { status: 200 });
  }) as typeof fetch;

  const client = new PlexClient({
    baseUrl: 'http://127.0.0.1:32400',
    token: 'tok',
    clientId: 'test',
    fetchFn
  });

  return { client, fetchFn };
}

describe('RoomManager Picker Sessions (Swipe Match, 1v1 Knockout, Slugs, Kick)', () => {
  it('validates custom vanity slugs and blocks reserved words or collisions', () => {
    expect(validateVanitySlug('Friday-Night')).toBe('friday-night');
    expect(() => validateVanitySlug('admin')).toThrow(/reserved/i);
    expect(() => validateVanitySlug('session')).toThrow(/reserved/i);
    expect(() => validateVanitySlug('ab')).toThrow();

    const { client, fetchFn } = createMockPlex();
    const rm = new RoomManager({
      getPlexClient: () => client,
      getPlexUrl: () => 'http://127.0.0.1:32400',
      clientIdentifier: 'test',
      fetchFn
    });

    try {
      const r1 = rm.createRoom({ slug: 'friday-night' });
      expect(r1.code).toBe('friday-night');
      expect(rm.getRoom('FRIDAY-NIGHT')).toBe(r1);
      expect(() => rm.createRoom({ slug: 'friday-night' })).toThrow(/already active/i);
    } finally {
      void rm.shutdown();
    }
  });

  it('deals independent shuffled decks, detects unanimous matches, propagates server meta, and kicks guests', async () => {
    const { client, fetchFn } = createMockPlex();
    const rm = new RoomManager({
      getPlexClient: () => client,
      getPlexUrl: () => 'http://127.0.0.1:32400',
      getServerMeta: () => ({ serverMachineId: 'srv-abc', serverName: 'HomeServer' }),
      clientIdentifier: 'test',
      fetchFn
    });

    try {
      const room = rm.createRoom({ name: 'Date Night' });
      const hostSock = createMockSocket();
      const guestSock = createMockSocket();

      rm.attachSocket(room, { id: 'host-1', name: 'Ryan', role: 'host' }, hostSock.ws);
      rm.attachSocket(room, { id: 'guest-1', name: 'Sam', role: 'guest' }, guestSock.ws);

      const snapshotEvt = hostSock.sent.find((e) => e.type === 'room:snapshot');
      expect(snapshotEvt?.type).toBe('room:snapshot');
      if (snapshotEvt?.type === 'room:snapshot') {
        expect(snapshotEvt.snapshot.serverMachineId).toBe('srv-abc');
        expect(snapshotEvt.snapshot.serverName).toBe('HomeServer');
      }

      await rm.startSwipeMatch(
        room,
        { libraryFilter: 'all', genre: null, unwatchedOnly: false, deckSize: 15 },
        'Ryan'
      );

      const hostSwipeEvt = [...hostSock.sent].reverse().find((e) => e.type === 'swipe:updated');
      const guestSwipeEvt = [...guestSock.sent].reverse().find((e) => e.type === 'swipe:updated');
      expect(hostSwipeEvt?.type).toBe('swipe:updated');
      expect(guestSwipeEvt?.type).toBe('swipe:updated');
      if (hostSwipeEvt?.type === 'swipe:updated' && guestSwipeEvt?.type === 'swipe:updated') {
        expect(hostSwipeEvt.selfSwipeOrder).toHaveLength(3);
        expect(guestSwipeEvt.selfSwipeOrder).toHaveLength(3);
      }

      const v1 = rm.recordSwipeVote(room, 'host-1', '101', 'yes');
      expect(v1.matchedMedia).toBeNull();
      const v2 = rm.recordSwipeVote(room, 'guest-1', '101', 'no');
      expect(v2.matchedMedia).toBeNull();

      rm.recordSwipeVote(room, 'host-1', '102', 'yes');
      const v4 = rm.recordSwipeVote(room, 'guest-1', '102', 'yes');
      expect(v4.matchedMedia?.ratingKey).toBe('102');

      expect(rm.kickParticipant(room, 'host-1', 'guest-1')).toBe(true);
      expect(rm.isParticipantKicked(room, 'guest-1')).toBe(true);
      expect(guestSock.getClosedCode()).toBe(4008);
    } finally {
      await rm.shutdown();
    }
  });

  it('runs synced multi-phone 1v1 Knockout voting with 1-1 tie detection, coin-flip tie-breaker, and majority advance', async () => {
    const { client, fetchFn } = createMockPlex();
    const rm = new RoomManager({
      getPlexClient: () => client,
      getPlexUrl: () => 'http://127.0.0.1:32400',
      clientIdentifier: 'test',
      fetchFn
    });

    try {
      const room = rm.createRoom({ name: 'Couple Picker' });
      const p1Sock = createMockSocket();
      const p2Sock = createMockSocket();

      rm.attachSocket(room, { id: 'host-1', name: 'Ryan', role: 'host' }, p1Sock.ws);
      rm.attachSocket(room, { id: 'guest-1', name: 'Sam', role: 'guest' }, p2Sock.ws);

      await rm.startSwipeMatch(
        room,
        { libraryFilter: 'all', genre: null, unwatchedOnly: false, deckSize: 15 },
        'Ryan'
      );

      rm.recordSwipeVote(room, 'host-1', '101', 'yes');
      rm.recordSwipeVote(room, 'guest-1', '101', 'yes');
      rm.recordSwipeVote(room, 'host-1', '103', 'yes');
      rm.recordSwipeVote(room, 'guest-1', '103', 'yes');

      // Cannot start 1v1 Knockout before everyone has finished swiping all cards in the deck
      expect(() => rm.startSwipeKnockout(room, 'Ryan')).toThrow(
        /Waiting for everyone to finish swiping/i
      );

      rm.recordSwipeVote(room, 'host-1', '102', 'no');
      rm.recordSwipeVote(room, 'guest-1', '102', 'no');

      const ko = rm.startSwipeKnockout(room, 'Ryan');
      expect(ko.roundContenderCount).toBe(2);
      expect(ko.tied).toBe(false);
      expect(ko.champion).toBeNull();
      expect(ko.lastCoinFlip).toBeNull();

      const matchup = ko.matchups[0];
      const afterP1 = rm.voteSwipeKnockout(room, 'host-1', matchup.left.ratingKey);
      expect(afterP1?.tied).toBe(false);
      expect(afterP1?.champion).toBeNull();
      // Cannot run tie-breaker when matchup is not currently tied
      expect(rm.resolveSwipeKnockoutTie(room, 'Ryan', 'coinflip')).toBeNull();

      const afterTie = rm.voteSwipeKnockout(room, 'guest-1', matchup.right.ratingKey);
      expect(afterTie?.tied).toBe(true);
      expect(afterTie?.champion).toBeNull();

      const afterCoin = rm.resolveSwipeKnockoutTie(room, 'Sam', 'coinflip');
      expect(afterCoin?.tied).toBe(false);
      expect(afterCoin?.champion).not.toBeNull();
      expect(afterCoin?.lastTieBreakMessage).toContain('Coin flip');
      expect(afterCoin?.lastCoinFlip?.id).toBeTruthy();
      expect(['left', 'right']).toContain(afterCoin?.lastCoinFlip?.winnerSide);
      expect(afterCoin?.lastCoinFlip?.winnerTitle).toBe(afterCoin?.champion?.title);

      // Restart knockout to verify majority agreement auto-advances immediately
      const ko2 = rm.startSwipeKnockout(room, 'Ryan');
      const m2 = ko2.matchups[0];
      rm.voteSwipeKnockout(room, 'host-1', m2.left.ratingKey);
      const agreed = rm.voteSwipeKnockout(room, 'guest-1', m2.left.ratingKey);
      expect(agreed?.champion?.ratingKey).toBe(m2.left.ratingKey);
    } finally {
      await rm.shutdown();
    }
  });

  it('prevents premature 1-player unanimous matches and re-evaluates knockout if a voter disconnects', async () => {
    const { client, fetchFn } = createMockPlex();
    const rm = new RoomManager({
      getPlexClient: () => client,
      getPlexUrl: () => 'http://127.0.0.1:32400',
      clientIdentifier: 'test',
      fetchFn
    });

    try {
      const room = rm.createRoom({ name: 'Solo Wait Test' });
      const p1Sock = createMockSocket();
      rm.attachSocket(room, { id: 'host-1', name: 'Ryan', role: 'host' }, p1Sock.ws);

      await rm.startSwipeMatch(
        room,
        { libraryFilter: 'all', genre: null, unwatchedOnly: false, deckSize: 15 },
        'Ryan'
      );

      // Only 1 connected participant: liking a card must NOT trigger a false unanimous match
      const soloVote = rm.recordSwipeVote(room, 'host-1', '101', 'yes');
      expect(soloVote.matchedMedia).toBeNull();
      expect(room.swipeMatch?.matchedRatingKeys).toEqual([]);
      expect(p1Sock.sent.some((e) => e.type === 'swipe:match')).toBe(false);

      // Finish remaining cards for host, then partner 2 joins and votes -> becomes unanimous!
      rm.recordSwipeVote(room, 'host-1', '102', 'yes');
      rm.recordSwipeVote(room, 'host-1', '103', 'no');

      const p2Sock = createMockSocket();
      rm.attachSocket(room, { id: 'guest-1', name: 'Sam', role: 'guest' }, p2Sock.ws);
      const partnerMatch = rm.recordSwipeVote(room, 'guest-1', '101', 'yes');
      expect(partnerMatch.matchedMedia?.ratingKey).toBe('101');
      rm.recordSwipeVote(room, 'guest-1', '102', 'yes');
      rm.recordSwipeVote(room, 'guest-1', '103', 'no');

      const ko = rm.startSwipeKnockout(room, 'Ryan');
      const m = ko.matchups[0];
      // Host votes; partner disconnects before voting -> remaining connected voter (host) becomes majority and resolves immediately
      rm.voteSwipeKnockout(room, 'host-1', m.right.ratingKey);
      expect(room.swipeMatch?.knockout?.champion).toBeNull();

      rm.detachSocket(room, 'guest-1', p2Sock.ws);
      expect(room.swipeMatch?.knockout?.champion?.ratingKey).toBe(m.right.ratingKey);
    } finally {
      await rm.shutdown();
    }
  });
});
