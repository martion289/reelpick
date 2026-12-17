import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import {
  GUEST_COOKIE_NAME,
  HOST_COOKIE_NAME,
  LEGACY_HOST_COOKIE_NAME,
  isAllowedWsOrigin,
  signSessionToken
} from '../../auth/tokens.js';
import { resolveRoomParticipant } from '../../context.js';
import { PlexClient } from '../../plex/client.js';

function createMockFetch(): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.startsWith('http://127.0.0.1:39999')) {
      return new Response('Unreachable', { status: 503 });
    }
    if (url.startsWith('http://127.0.0.1:39998')) {
      return new Response(
        JSON.stringify({ MediaContainer: { machineIdentifier: 'other-machine', version: '1.41' } }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('/identity')) {
      return new Response(
        JSON.stringify({ MediaContainer: { machineIdentifier: 'mock-machine', version: '1.41' } }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('/photo/:/transcode')) {
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'content-type': 'image/jpeg' }
      });
    }
    if (url.includes('/library/sections/1/all')) {
      return new Response(
        JSON.stringify({
          MediaContainer: {
            Metadata: [
              {
                ratingKey: '555',
                type: 'movie',
                title: 'Inception',
                year: 2010,
                duration: 8_880_000,
                audienceRating: 8.8,
                thumb: '/library/metadata/555/thumb/123'
              },
              {
                ratingKey: '556',
                type: 'movie',
                title: 'Short Indie',
                year: 2022,
                duration: 5_100_000,
                audienceRating: 6.9,
                thumb: '/library/metadata/556/thumb/456'
              },
              {
                ratingKey: '557',
                type: 'movie',
                title: 'Elf',
                year: 2003,
                duration: 5_820_000,
                audienceRating: 7.4,
                summary: 'Raised by Santa elves at the North Pole, Buddy travels to New York for Christmas.',
                thumb: '/library/metadata/557/thumb/789'
              }
            ]
          }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('/library/sections/2/all')) {
      return new Response(
        JSON.stringify({
          MediaContainer: {
            Metadata: [
              {
                ratingKey: '601',
                type: 'show',
                title: 'Dash & Lily',
                year: 2020,
                duration: 1_500_000,
                audienceRating: 7.5,
                summary: 'A whirlwind holiday Christmas romance across New York City.'
              }
            ]
          }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('/collections') || url.includes('/genre')) {
      return new Response(
        JSON.stringify({ MediaContainer: { Directory: [], Metadata: [] } }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('/library/sections')) {
      return new Response(
        JSON.stringify({
          MediaContainer: {
            Directory: [
              { key: '1', title: 'Movies', type: 'movie' },
              { key: '2', title: 'TV Shows', type: 'show' }
            ]
          }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;
}

describe('Security, Guest Isolation, Setup & OAuth Return', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  async function setupTestServer(options: { preconfigure?: boolean } = {}) {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'reelpick-test-'));
    tempDirs.push(dataDir);

    const secret = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const built = await buildApp({
      configOverrides: {
        NODE_ENV: 'test',
        DATA_DIR: dataDir,
        ...(options.preconfigure !== false ? { APP_SECRET: secret } : {}),
        PLEX_URL: 'http://127.0.0.1:32400',
        PUBLIC_URL: 'https://swipe.example.com'
      },
      fetchFn: createMockFetch(),
      serveStatic: false
    });

    if (options.preconfigure !== false) {
      built.ctx.storage.setOwnerAuth({
        plexToken: 'super-secret-media-token',
        plexUserId: 42,
        username: 'HostOwner',
        serverMachineId: 'mock-machine',
        serverName: 'HomeServer',
        plexUrl: 'http://127.0.0.1:32400',
        updatedAtMs: Date.now()
      });
      built.ctx.refreshPlexClient();
    }

    const activeSecret = built.config.appSecret;
    const hostCookie = signSessionToken(
      {
        kind: 'host',
        role: 'admin',
        plexUserId: 42,
        username: 'HostOwner',
        exp: Date.now() + 3_600_000
      },
      activeSecret
    );

    const friendCookie = signSessionToken(
      {
        kind: 'host',
        role: 'friend',
        plexUserId: 99,
        username: 'FriendUser',
        exp: Date.now() + 3_600_000
      },
      activeSecret
    );

    return { ...built, dataDir, hostCookie, friendCookie };
  }

  it('auto-generates and persists secret.key when APP_SECRET is omitted', async () => {
    const { app, dataDir } = await setupTestServer({ preconfigure: false });
    try {
      expect(fs.existsSync(path.join(dataDir, 'secret.key'))).toBe(true);
      const status = await app.inject({ method: 'GET', url: '/api/setup/status' });
      expect(status.statusCode).toBe(200);
      expect(status.json().configured).toBe(false);
    } finally {
      await app.close();
    }
  });

  it('isolates library/admin routes, enforces deck-scoped artwork access, and supports legacy wt_host cookies', async () => {
    const { app, ctx, hostCookie, friendCookie } = await setupTestServer();
    try {
      const healthRes = await app.inject({ method: 'GET', url: '/api/health' });
      expect(healthRes.statusCode).toBe(200);
      expect(healthRes.json().hostAuthenticated).toBe(true);

      // Legacy wt_host cookie continues authenticating owners seamlessly
      const legacyMe = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { cookie: `${LEGACY_HOST_COOKIE_NAME}=${hostCookie}` }
      });
      expect(legacyMe.statusCode).toBe(200);
      expect(legacyMe.json().authenticated).toBe(true);

      // Unauthenticated cannot browse library
      const unauthLib = await app.inject({ method: 'GET', url: '/api/plex/libraries' });
      expect(unauthLib.statusCode).toBe(401);

      // Friend blocked when allowPlexFriends is false; allowed to browse libraries when true, still 403 on /api/admin
      ctx.storage.setFriendAuth({
        plexToken: 'friend-token',
        plexUserId: 99,
        username: 'FriendUser',
        updatedAtMs: Date.now()
      });
      ctx.storage.updateSettings({ allowPlexFriends: false });
      const friendBlocked = await app.inject({
        method: 'GET',
        url: '/api/plex/libraries',
        headers: { cookie: `${HOST_COOKIE_NAME}=${friendCookie}` }
      });
      expect(friendBlocked.statusCode).toBe(401);

      ctx.storage.updateSettings({ allowPlexFriends: true });
      const friendAllowedLib = await app.inject({
        method: 'GET',
        url: '/api/plex/libraries',
        headers: { cookie: `${HOST_COOKIE_NAME}=${friendCookie}` }
      });
      expect(friendAllowedLib.statusCode).toBe(200);

      const friendBlockedAdmin = await app.inject({
        method: 'GET',
        url: '/api/admin/overview',
        headers: { cookie: `${HOST_COOKIE_NAME}=${friendCookie}` }
      });
      expect(friendBlockedAdmin.statusCode).toBe(403);

      // Host creates PIN-protected session with auto-dealt swipe deck
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/rooms',
        headers: { cookie: `${HOST_COOKIE_NAME}=${hostCookie}` },
        payload: {
          name: 'Friday Picker',
          slug: 'friday-night',
          pin: '2468',
          autoStartSwipe: { category: 'wildcard', libraryFilter: 'all', genre: null, unwatchedOnly: false, deckSize: 10 }
        }
      });
      expect(createRes.statusCode).toBe(201);
      const { code } = createRes.json() as { code: string };
      expect(code).toBe('friday-night');

      // Wrong PIN rejected
      const badJoin = await app.inject({
        method: 'POST',
        url: `/api/rooms/${code}/join`,
        payload: { name: 'GuestAlex', pin: '0000' }
      });
      expect(badJoin.statusCode).toBe(401);

      // Valid PIN succeeds
      const goodJoin = await app.inject({
        method: 'POST',
        url: `/api/rooms/${code}/join`,
        payload: { name: 'GuestAlex', pin: '2468' }
      });
      expect(goodJoin.statusCode).toBe(200);
      const { guestToken } = goodJoin.json() as { guestToken: string };
      expect(guestToken).toBeTruthy();

      // Guest cannot browse host libraries
      const guestLib = await app.inject({
        method: 'GET',
        url: '/api/plex/libraries',
        headers: { cookie: `${GUEST_COOKIE_NAME}=${guestToken}` }
      });
      expect(guestLib.statusCode).toBe(403);

      // Guest CAN load artwork belonging to active swipe deck, blocked from probing arbitrary paths
      const goodArt = await app.inject({
        method: 'GET',
        url: `/api/rooms/${code}/artwork?path=${encodeURIComponent('/library/metadata/555/thumb/123')}`,
        headers: { cookie: `${GUEST_COOKIE_NAME}=${guestToken}` }
      });
      expect(goodArt.statusCode).toBe(200);

      const badArt = await app.inject({
        method: 'GET',
        url: `/api/rooms/${code}/artwork?path=${encodeURIComponent('/library/metadata/999/thumb/1')}`,
        headers: { cookie: `${GUEST_COOKIE_NAME}=${guestToken}` }
      });
      expect(badArt.statusCode).toBe(403);
    } finally {
      await app.close();
    }
  });

  it('validates untrusted WebSocket origins including missing Origin when required', () => {
    expect(
      isAllowedWsOrigin('https://swipe.example.com', 'https://swipe.example.com', 'swipe.example.com')
    ).toBe(true);
    expect(
      isAllowedWsOrigin('https://evil.attacker', 'https://swipe.example.com', 'swipe.example.com')
    ).toBe(false);
    expect(
      isAllowedWsOrigin(undefined, 'https://swipe.example.com', 'swipe.example.com', true)
    ).toBe(false);
  });

  it('enables allowPlexFriends by default, discovers curated categories with serverMachineId, and isolates single-account couple seats', async () => {
    const { app, ctx, hostCookie } = await setupTestServer();
    try {
      expect(ctx.storage.getSettings().allowPlexFriends).toBe(true);

      const discoverShort = await app.inject({
        method: 'GET',
        url: '/api/plex/discover?category=short-sweet&filter=movie&count=10',
        headers: { cookie: `${HOST_COOKIE_NAME}=${hostCookie}` }
      });
      expect(discoverShort.statusCode).toBe(200);
      const shortBody = discoverShort.json() as {
        items: Array<{ ratingKey: string }>;
        serverMachineId?: string;
      };
      expect(shortBody.serverMachineId).toBe('mock-machine');
      expect(shortBody.items.some((i) => i.ratingKey === '556')).toBe(true);

      const discoverChristmas = await app.inject({
        method: 'GET',
        url: '/api/plex/discover?category=wildcard&filter=movie&genre=Christmas&count=10',
        headers: { cookie: `${HOST_COOKIE_NAME}=${hostCookie}` }
      });
      expect(discoverChristmas.statusCode).toBe(200);
      const christmasBody = discoverChristmas.json() as {
        items: Array<{ ratingKey: string; type: string; title: string }>;
      };
      expect(christmasBody.items.map((i) => i.ratingKey)).toEqual(['557']);
      expect(christmasBody.items[0].type).toBe('movie');

      const pickerCreate = await app.inject({
        method: 'POST',
        url: '/api/rooms',
        headers: { cookie: `${HOST_COOKIE_NAME}=${hostCookie}` },
        payload: {
          name: 'Couple Picker',
          autoStartSwipe: { category: 'award-winning', libraryFilter: 'all', genre: null, unwatchedOnly: false, deckSize: 10 }
        }
      });
      expect(pickerCreate.statusCode).toBe(201);
      const { code } = pickerCreate.json() as { code: string };
      const createdRoom = ctx.roomManager.getRoom(code)!;
      expect(createdRoom.swipeMatch?.deck.length).toBeGreaterThan(0);

      // Partner 2 joins with the SAME rp_host cookie via forceGuestSeat: true
      const partnerJoin = await app.inject({
        method: 'POST',
        url: `/api/rooms/${code}/join`,
        headers: { cookie: `${HOST_COOKIE_NAME}=${hostCookie}` },
        payload: { name: 'Sarah', forceGuestSeat: true }
      });
      expect(partnerJoin.statusCode).toBe(200);
      const { guestToken, participantId, role } = partnerJoin.json() as {
        guestToken: string;
        participantId: string;
        role: string;
      };
      expect(role).toBe('guest');
      expect(participantId).not.toBe('host-42');

      const partnerResolved = resolveRoomParticipant(
        {
          headers: {},
          query: {},
          cookies: {
            [HOST_COOKIE_NAME]: hostCookie,
            [GUEST_COOKIE_NAME]: guestToken
          }
        } as unknown as Parameters<typeof resolveRoomParticipant>[0],
        ctx,
        code
      );
      expect(partnerResolved?.id).toBe(participantId);
      expect(partnerResolved?.name).toBe('Sarah');
      expect(partnerResolved?.role).toBe('guest');
    } finally {
      await app.close();
    }
  });

  it('builds strict same-origin forwardUrl and uses ReelPick product branding on PIN creation', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'reelpick-oauth-test-'));
    tempDirs.push(dataDir);

    let capturedProductHeader: string | undefined;
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('https://plex.tv/api/v2/pins')) {
        const headers = new Headers(init?.headers);
        capturedProductHeader = headers.get('X-Plex-Product') ?? undefined;
        return new Response(JSON.stringify({ id: 987654, code: 'PINCODE1' }), {
          status: 201,
          headers: { 'content-type': 'application/json' }
        });
      }
      return new Response('Not Found', { status: 404 });
    };

    const { app } = await buildApp({
      configOverrides: {
        NODE_ENV: 'test',
        DATA_DIR: dataDir,
        APP_SECRET: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        PUBLIC_URL: 'https://swipe.example.com'
      },
      fetchFn: mockFetch,
      serveStatic: false
    });

    try {
      const validPin = await app.inject({
        method: 'POST',
        url: '/api/auth/plex/pin',
        headers: { host: 'swipe.example.com', 'x-forwarded-proto': 'https' },
        payload: { returnPath: '/?category=unwatched' }
      });
      expect(validPin.statusCode).toBe(200);
      expect(capturedProductHeader).toBe('ReelPick');

      const { authUrl } = validPin.json() as { authUrl: string };
      const authParams = new URLSearchParams(authUrl.split('#?')[1] ?? '');
      expect(authParams.get('context[device][product]')).toBe('ReelPick');
      expect(authParams.get('forwardUrl')).toBe(
        'https://swipe.example.com/?category=unwatched&authPin=987654'
      );

      for (const badPath of ['https://evil.com/x', '//evil.com/x', '/\\evil.com', '/bad\r\n']) {
        const badRes = await app.inject({
          method: 'POST',
          url: '/api/auth/plex/pin',
          headers: { host: 'swipe.example.com', 'x-forwarded-proto': 'https' },
          payload: { returnPath: badPath }
        });
        expect(badRes.statusCode).toBe(200);
        const badBody = badRes.json() as { authUrl: string };
        const badParams = new URLSearchParams(badBody.authUrl.split('#?')[1] ?? '');
        const forward = new URL(badParams.get('forwardUrl')!);
        expect(forward.origin).toBe('https://swipe.example.com');
        expect(forward.pathname).toBe('/');
        expect(forward.searchParams.get('authPin')).toBe('987654');
      }

      const emptyPin = await app.inject({
        method: 'POST',
        url: '/api/setup/plex/pin',
        headers: {
          host: 'evil.attacker',
          'x-forwarded-host': 'evil.attacker',
          'x-forwarded-proto': 'http'
        }
      });
      expect(emptyPin.statusCode).toBe(200);
      const emptyParams = new URLSearchParams(
        ((emptyPin.json() as { authUrl: string }).authUrl.split('#?')[1] ?? '')
      );
      expect(emptyParams.get('forwardUrl')).toBe('https://swipe.example.com/?setupPin=987654');
    } finally {
      await app.close();
    }
  });

  it('hides plexUrl from unauthenticated setup status, validates admin plexUrl, and caches artwork', async () => {
    const { app, hostCookie } = await setupTestServer();
    try {
      const publicStatus = await app.inject({ method: 'GET', url: '/api/setup/status' });
      expect(publicStatus.statusCode).toBe(200);
      expect(publicStatus.json()).toEqual({ configured: true });

      const adminStatus = await app.inject({
        method: 'GET',
        url: '/api/setup/status',
        headers: { cookie: `${HOST_COOKIE_NAME}=${hostCookie}` }
      });
      expect(adminStatus.statusCode).toBe(200);
      expect(adminStatus.json().plexUrl).toBe('http://127.0.0.1:32400');

      const badScheme = await app.inject({
        method: 'PATCH',
        url: '/api/admin/settings',
        headers: { cookie: `${HOST_COOKIE_NAME}=${hostCookie}` },
        payload: { plexUrl: 'ftp://127.0.0.1:32400' }
      });
      expect(badScheme.statusCode).toBe(400);

      const unreachable = await app.inject({
        method: 'PATCH',
        url: '/api/admin/settings',
        headers: { cookie: `${HOST_COOKIE_NAME}=${hostCookie}` },
        payload: { plexUrl: 'http://127.0.0.1:39999' }
      });
      expect(unreachable.statusCode).toBe(400);

      const wrongMachine = await app.inject({
        method: 'PATCH',
        url: '/api/admin/settings',
        headers: { cookie: `${HOST_COOKIE_NAME}=${hostCookie}` },
        payload: { plexUrl: 'http://127.0.0.1:39998' }
      });
      expect(wrongMachine.statusCode).toBe(400);

      let artFetches = 0;
      const countingFetch: typeof fetch = async () => {
        artFetches += 1;
        return new Response(new Uint8Array([9, 8, 7]), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' }
        });
      };
      const cachedClient = new PlexClient({
        baseUrl: 'http://127.0.0.1:32400',
        token: 'tok-cache',
        clientId: 'cid',
        fetchFn: countingFetch
      });
      const first = await cachedClient.fetchArtwork('/library/metadata/1/thumb/999', 400, 600);
      const second = await cachedClient.fetchArtwork('/library/metadata/1/thumb/999', 400, 600);
      expect(first?.buffer).toEqual(second?.buffer);
      expect(artFetches).toBe(1);
    } finally {
      await app.close();
    }
  });
});
