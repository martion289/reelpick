import type {
  AdminOverview,
  AuthUser,
  DiscoveredPlexServer,
  PlexGenre,
  PlexLibrarySection,
  RoomPublicInfo,
  SetupStatus,
  SoloDiscoverRequest,
  SoloDiscoverResponse,
  SwipeMatchConfig
} from '@reelpick/shared';

async function fetchJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined)
  };
  if (init.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers
  });

  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export const api = {
  // Setup Wizard
  getSetupStatus: () => fetchJson<SetupStatus>('/api/setup/status'),

  createSetupPin: (returnPath?: string) =>
    fetchJson<{ id: number; code: string; authUrl: string }>('/api/setup/plex/pin', {
      method: 'POST',
      ...(returnPath ? { body: JSON.stringify({ returnPath }) } : {})
    }),

  pollSetupPin: (pinId: number) =>
    fetchJson<{
      claimed: boolean;
      setupTicket?: string;
      username?: string;
      servers?: DiscoveredPlexServer[];
    }>(`/api/setup/plex/pin/${pinId}`),

  rediscoverServers: (setupTicket: string) =>
    fetchJson<{ servers: DiscoveredPlexServer[] }>('/api/setup/plex/servers', {
      method: 'POST',
      body: JSON.stringify({ setupTicket })
    }),

  completeSetup: (input: {
    setupTicket: string;
    plexUrl: string;
    allowPlexFriends: boolean;
  }) =>
    fetchJson<{ configured: boolean; user: AuthUser }>('/api/setup/complete', {
      method: 'POST',
      body: JSON.stringify(input)
    }),

  // Auth
  getAuthMe: () => fetchJson<{ authenticated: boolean; user: AuthUser | null }>('/api/auth/me'),

  createPlexPin: (returnPath?: string) =>
    fetchJson<{ id: number; code: string; authUrl: string }>('/api/auth/plex/pin', {
      method: 'POST',
      ...(returnPath ? { body: JSON.stringify({ returnPath }) } : {})
    }),

  pollPlexPin: (pinId: number) =>
    fetchJson<{ authenticated: boolean; user?: AuthUser }>(`/api/auth/plex/pin/${pinId}`),

  logout: () => fetchJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  // Admin
  getAdminOverview: () => fetchJson<AdminOverview>('/api/admin/overview'),

  updateAdminSettings: (input: {
    plexUrl?: string;
    allowPlexFriends?: boolean;
  }) =>
    fetchJson<{ ok: boolean }>('/api/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify(input)
    }),

  adminCloseRoom: (code: string) =>
    fetchJson<{ ok: boolean }>(`/api/admin/rooms/${encodeURIComponent(code)}`, {
      method: 'DELETE'
    }),

  // Library Discovery
  getLibraries: () => fetchJson<{ sections: PlexLibrarySection[] }>('/api/plex/libraries'),

  getGenres: (filter = 'movie') =>
    fetchJson<{ genres: PlexGenre[] }>(`/api/plex/genres?filter=${encodeURIComponent(filter)}`),

  discoverPlex: (input: SoloDiscoverRequest) => {
    const params = new URLSearchParams({
      category: input.category,
      filter: input.libraryFilter,
      count: String(input.deckSize)
    });
    if (input.genre) params.set('genre', input.genre);
    if (input.unwatchedOnly) params.set('unwatchedOnly', '1');
    return fetchJson<SoloDiscoverResponse>(`/api/plex/discover?${params.toString()}`);
  },

  // Picker Sessions
  createRoom: (input: {
    name?: string;
    slug?: string;
    pin?: string;
    autoStartSwipe?: SwipeMatchConfig;
  }) =>
    fetchJson<{
      code: string;
      name: string;
      hasPin: boolean;
    }>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(input)
    }),

  getRoomInfo: (code: string) =>
    fetchJson<RoomPublicInfo>(`/api/rooms/${encodeURIComponent(code)}/info`),

  joinRoom: (code: string, input: { name: string; pin?: string; forceGuestSeat?: boolean }) =>
    fetchJson<{
      joined: boolean;
      role: 'host' | 'guest';
      participantId: string;
      name: string;
      roomCode: string;
      guestToken?: string;
    }>(`/api/rooms/${encodeURIComponent(code)}/join`, {
      method: 'POST',
      body: JSON.stringify(input)
    })
};
