import {
  findSeasonalGenre,
  type MediaSummary,
  type PlexGenre,
  type PlexLibrarySection,
  type SeasonalGenreOption,
  type SoloDiscoverRequest,
  type SwipeMatchConfig
} from '@reelpick/shared';

interface SeasonalMatcher {
  collectionRegex: RegExp;
  genreNames: string[];
  textRegex: RegExp;
  classicTitles: string[];
}

const SEASONAL_MATCHERS: Record<SeasonalGenreOption['id'], SeasonalMatcher> = {
  christmas: {
    collectionRegex: /christmas|xmas|holiday|festive|santa|yuletide/i,
    genreNames: ['holiday', 'christmas'],
    textRegex:
      /\b(christmas|xmas|santa|claus|noel|grinch|scrooge|elf|polar express|mistletoe|reindeer|rudolph|north pole|yuletide|jingle|nutcracker|nativity|krampus|frosty|snowman|festive|christmas eve|holiday spirit)\b/i,
    classicTitles: [
      'home alone',
      'die hard',
      'love actually',
      "it's a wonderful life",
      'miracle on 34th street',
      'the holiday',
      'klaus',
      'arthur christmas',
      'gremlins',
      'the nightmare before christmas',
      'tokyo godfathers',
      'the holdovers',
      'bad santa',
      'trading places',
      'scrooged',
      'jingle all the way',
      'a boy called christmas',
      'spirited',
      'red one',
      'the polar express',
      "national lampoon's christmas vacation",
      'a christmas story',
      'a christmas carol',
      'the muppet christmas carol',
      'the santa clause',
      'last christmas',
      'deck the halls',
      'four christmases',
      'office christmas party',
      'the family stone',
      'violent night',
      'happiest season',
      'noelle'
    ]
  },
  halloween: {
    collectionRegex: /halloween|spooky|horror|slasher|monster|haunted/i,
    genreNames: ['horror'],
    textRegex:
      /\b(halloween|spooky|vampire|zombie|haunted|ghost|witch|werewolf|slasher|pumpkin|dracula|frankenstein|exorcist|conjuring|poltergeist|trick or treat|hocus pocus|beetlejuice|addams family|coraline|scream|nightmare on elm|friday the 13th|ghostbusters)\b/i,
    classicTitles: [
      'halloween',
      'hocus pocus',
      'beetlejuice',
      'the nightmare before christmas',
      'coraline',
      'scream',
      'ghostbusters',
      'the shining',
      'psycho',
      'get out',
      'hereditary',
      'casper',
      'the addams family',
      'shaun of the dead'
    ]
  },
  valentines: {
    collectionRegex: /valentine|romance|rom-com|romcom|love/i,
    genreNames: ['romance'],
    textRegex:
      /\b(valentine|rom-com|romcom|soulmate|love story|wedding|romance|fall in love|first love|heartbreak|cupid)\b/i,
    classicTitles: [
      'the notebook',
      'pride and prejudice',
      'when harry met sally',
      'notting hill',
      '10 things i hate about you',
      'crazy stupid love',
      'la la land',
      'about time',
      'eternal sunshine of the spotless mind',
      'before sunrise',
      'pretty woman',
      'bridget jones'
    ]
  },
  summer: {
    collectionRegex: /summer|beach|vacation|road trip|tropical/i,
    genreNames: [],
    textRegex:
      /\b(summer|beach|vacation|road trip|island|surf|camp|tropical|ocean|shark|jaws|poolside|sunshine|resort|heatwave)\b/i,
    classicTitles: [
      'jaws',
      'stand by me',
      'dazed and confused',
      'dirty dancing',
      'mamma mia',
      'palm springs',
      'moonrise kingdom',
      'the sandlot',
      'forgetting sarah marshall',
      'call me by your name',
      'do the right thing',
      'wet hot american summer'
    ]
  }
};

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (val == null) return [];
  return Array.isArray(val) ? val : [val];
}

interface RawPlexMetadata {
  ratingKey: string | number;
  parentRatingKey?: string | number;
  type?: string;
  title?: string;
  grandparentTitle?: string;
  parentTitle?: string;
  parentIndex?: number;
  index?: number;
  year?: number;
  duration?: number;
  viewOffset?: number;
  thumb?: string;
  art?: string;
  grandparentThumb?: string;
  parentThumb?: string;
  summary?: string;
  rating?: number;
  audienceRating?: number;
  contentRating?: string;
  childCount?: number;
  Genre?: Array<{ tag?: string }> | { tag?: string };
}

function normalizeSummary(item: RawPlexMetadata): MediaSummary {
  const rawType = item.type ?? 'movie';
  const type: MediaSummary['type'] =
    rawType === 'episode' || rawType === 'show' || rawType === 'season' ? rawType : 'movie';

  const genres = asArray(item.Genre)
    .map((g) => g.tag)
    .filter((t): t is string => Boolean(t));

  return {
    ratingKey: String(item.ratingKey),
    type,
    title: item.title ?? 'Untitled',
    grandparentTitle: item.grandparentTitle,
    parentTitle: item.parentTitle,
    parentIndex: item.parentIndex,
    index: item.index,
    year: item.year,
    durationMs: typeof item.duration === 'number' ? item.duration : 0,
    viewOffsetMs: typeof item.viewOffset === 'number' ? item.viewOffset : undefined,
    thumb: item.thumb || item.parentThumb || item.grandparentThumb,
    art: item.art,
    summary: item.summary,
    rating:
      typeof item.audienceRating === 'number'
        ? item.audienceRating
        : typeof item.rating === 'number'
          ? item.rating
          : undefined,
    genres: genres.length > 0 ? genres : undefined,
    contentRating: item.contentRating,
    childCount: typeof item.childCount === 'number' ? item.childCount : undefined
  };
}

export function shuffleCopy<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

interface ArtworkCacheEntry {
  contentType: string;
  buffer: Buffer;
  expiresAt: number;
}

interface MetaCacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface FetchScopedCaches {
  libraries: Map<string, MetaCacheEntry<PlexLibrarySection[]>>;
  sectionGenres: Map<string, MetaCacheEntry<Array<{ key: string; title: string }>>>;
  collections: Map<string, MetaCacheEntry<Array<{ ratingKey: string; title: string }>>>;
  artwork: Map<string, ArtworkCacheEntry>;
  artworkBytes: number;
}

const META_CACHE_TTL_MS = 5 * 60_000;
const ARTWORK_CACHE_TTL_MS = 30 * 60_000;
const ARTWORK_CACHE_MAX_ENTRIES = 120;
const ARTWORK_CACHE_MAX_BYTES = 20 * 1024 * 1024;

const cachesByFetch = new WeakMap<typeof fetch, FetchScopedCaches>();

function getScopedCaches(fetchFn: typeof fetch): FetchScopedCaches {
  let caches = cachesByFetch.get(fetchFn);
  if (!caches) {
    caches = {
      libraries: new Map(),
      sectionGenres: new Map(),
      collections: new Map(),
      artwork: new Map(),
      artworkBytes: 0
    };
    cachesByFetch.set(fetchFn, caches);
  }
  return caches;
}

function withTimeoutSignal(init: RequestInit, timeoutMs: number): AbortSignal | undefined {
  if (init.signal) return init.signal;
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(timeoutMs);
  }
  return undefined;
}

export interface PlexClientOptions {
  baseUrl: string;
  token: string;
  clientId: string;
  fetchFn?: typeof fetch;
}

export class PlexClient {
  readonly baseUrl: string;
  readonly token: string;
  readonly clientId: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: PlexClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.token = options.token;
    this.clientId = options.clientId;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      Accept: 'application/json',
      'X-Plex-Token': this.token,
      'X-Plex-Client-Identifier': this.clientId,
      'X-Plex-Product': 'ReelPick',
      'X-Plex-Version': '3.0.1',
      'X-Plex-Platform': 'Web',
      ...extra
    };
  }

  async requestJson<T>(
    pathAndQuery: string,
    init: RequestInit = {},
    timeoutMs = 10_000
  ): Promise<T> {
    const url = `${this.baseUrl}${pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`}`;
    const res = await this.fetchFn(url, {
      ...init,
      signal: withTimeoutSignal(init, timeoutMs),
      headers: {
        ...this.headers(),
        ...(init.headers as Record<string, string> | undefined)
      }
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Media API error ${res.status} for ${pathAndQuery}: ${text.slice(0, 200)}`);
    }

    return (await res.json()) as T;
  }

  async requestRaw(
    pathAndQuery: string,
    init: RequestInit = {},
    timeoutMs = 10_000
  ): Promise<Response> {
    const url = `${this.baseUrl}${pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`}`;
    return this.fetchFn(url, {
      ...init,
      signal: withTimeoutSignal(init, timeoutMs),
      headers: {
        ...this.headers(),
        ...(init.headers as Record<string, string> | undefined)
      }
    });
  }

  async checkHealth(): Promise<{ ok: boolean; machineIdentifier?: string; version?: string }> {
    try {
      const json = await this.requestJson<{
        MediaContainer?: { machineIdentifier?: string; version?: string };
      }>('/identity', {}, 3000);
      return {
        ok: true,
        machineIdentifier: json.MediaContainer?.machineIdentifier,
        version: json.MediaContainer?.version
      };
    } catch {
      return { ok: false };
    }
  }

  async getLibraries(): Promise<PlexLibrarySection[]> {
    const caches = getScopedCaches(this.fetchFn);
    const cacheKey = `${this.baseUrl}|${this.token}`;
    const now = Date.now();
    const cached = caches.libraries.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }

    const json = await this.requestJson<{
      MediaContainer?: {
        Directory?: Array<{ key: string; title: string; type: string }>;
      };
    }>('/library/sections');

    const sections = asArray(json.MediaContainer?.Directory)
      .filter((d) => d.type === 'movie' || d.type === 'show')
      .map((d) => ({
        key: String(d.key),
        title: d.title,
        type: d.type as 'movie' | 'show'
      }));

    if (caches.libraries.size >= 100) caches.libraries.clear();
    caches.libraries.set(cacheKey, { value: sections, expiresAt: now + META_CACHE_TTL_MS });
    return sections;
  }

  private async getSectionGenresDirect(
    sectionKey: string
  ): Promise<Array<{ key: string; title: string }>> {
    const caches = getScopedCaches(this.fetchFn);
    const cacheKey = `${this.baseUrl}|${this.token}|sec:${sectionKey}`;
    const now = Date.now();
    const cached = caches.sectionGenres.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }

    const json = await this.requestJson<{
      MediaContainer?: {
        Directory?: Array<{ key: string; title: string }>;
      };
    }>(`/library/sections/${encodeURIComponent(sectionKey)}/genre`).catch(() => ({
      MediaContainer: { Directory: [] }
    }));

    const items = asArray<{ key: string; title: string }>(json.MediaContainer?.Directory)
      .filter((g) => Boolean(g.title))
      .map((g) => ({ key: String(g.key), title: g.title }));

    if (caches.sectionGenres.size >= 200) caches.sectionGenres.clear();
    caches.sectionGenres.set(cacheKey, { value: items, expiresAt: now + META_CACHE_TTL_MS });
    return items;
  }

  async getGenres(libraryFilter = 'movie'): Promise<PlexGenre[]> {
    const sections = await this.getLibraries();
    const targetSections = sections.filter((s) => {
      if (libraryFilter === 'all') return true;
      if (libraryFilter === 'movie' || libraryFilter === 'show') return s.type === libraryFilter;
      return s.key === libraryFilter;
    });

    const sectionLists = await Promise.all(
      targetSections.map(async (sec) => ({
        secKey: sec.key,
        genres: await this.getSectionGenresDirect(sec.key)
      }))
    );

    const genreMap = new Map<string, PlexGenre>();
    for (const { secKey, genres } of sectionLists) {
      for (const g of genres) {
        const existing: PlexGenre = genreMap.get(g.title) ?? {
          title: g.title,
          keysBySection: {}
        };
        existing.keysBySection[secKey] = g.key;
        genreMap.set(g.title, existing);
      }
    }

    return [...genreMap.values()].sort((a, b) => a.title.localeCompare(b.title));
  }

  async getSectionItems(
    sectionId: string,
    opts: {
      start?: number;
      size?: number;
      sort?: string;
      genreKey?: string;
      unwatchedOnly?: boolean;
      watchedOnly?: boolean;
    } = {}
  ): Promise<{ items: MediaSummary[]; totalSize: number }> {
    const params = new URLSearchParams({
      'X-Plex-Container-Start': String(opts.start ?? 0),
      'X-Plex-Container-Size': String(opts.size ?? 48)
    });
    if (opts.sort) params.set('sort', opts.sort);
    if (opts.genreKey) params.set('genre', opts.genreKey);
    if (opts.unwatchedOnly) params.set('unwatched', '1');
    if (opts.watchedOnly) params.set('unwatched', '0');

    const json = await this.requestJson<{
      MediaContainer?: { totalSize?: number; Metadata?: RawPlexMetadata[] };
    }>(`/library/sections/${encodeURIComponent(sectionId)}/all?${params.toString()}`);

    const items = asArray(json.MediaContainer?.Metadata).map(normalizeSummary);
    return {
      items,
      totalSize: json.MediaContainer?.totalSize ?? items.length
    };
  }

  private async getSeasonalDeckCandidates(
    seasonId: SeasonalGenreOption['id'],
    targetSections: PlexLibrarySection[],
    opts: { unwatchedOnly: boolean; deckSize: number }
  ): Promise<MediaSummary[]> {
    const matcher = SEASONAL_MATCHERS[seasonId];
    const results: MediaSummary[] = [];
    const seenKeys = new Set<string>();

    const addUnique = (items: MediaSummary[]) => {
      for (const item of items) {
        if (!seenKeys.has(item.ratingKey)) {
          seenKeys.add(item.ratingKey);
          results.push(item);
        }
      }
    };

    const matchesItem = (item: MediaSummary) => {
      const lowerTitle = item.title.trim().toLowerCase();
      if (matcher.classicTitles.some((classic) => lowerTitle.includes(classic))) {
        return true;
      }
      if (
        item.genres?.some((g) => matcher.genreNames.includes(g.trim().toLowerCase()))
      ) {
        return true;
      }
      const haystack = `${item.title} ${item.summary ?? ''}`;
      return matcher.textRegex.test(haystack);
    };

    // Pre-fetch matching collections and matching genre keys once across all target sections
    const caches = getScopedCaches(this.fetchFn);
    const matchingGenreKeysBySec = new Map<string, string[]>();

    await Promise.all(
      targetSections.map(async (sec) => {
        const colCacheKey = `${this.baseUrl}|${this.token}|col:${sec.key}`;
        const now = Date.now();
        let cols = caches.collections.get(colCacheKey);
        if (!cols || cols.expiresAt <= now) {
          const colsJson = await this.requestJson<{
            MediaContainer?: {
              Metadata?: Array<{ ratingKey?: string | number; title?: string }>;
            };
          }>(`/library/sections/${encodeURIComponent(sec.key)}/collections`).catch(
            (): {
              MediaContainer?: {
                Metadata?: Array<{ ratingKey?: string | number; title?: string }>;
              };
            } => ({ MediaContainer: { Metadata: [] } })
          );
          const parsedCols = asArray<{ ratingKey?: string | number; title?: string }>(
            colsJson.MediaContainer?.Metadata
          )
            .filter((col): col is { ratingKey: string | number; title: string } =>
              Boolean(col.title && col.ratingKey)
            )
            .map((col) => ({ ratingKey: String(col.ratingKey), title: col.title }));
          if (caches.collections.size >= 200) caches.collections.clear();
          cols = { value: parsedCols, expiresAt: now + META_CACHE_TTL_MS };
          caches.collections.set(colCacheKey, cols);
        }

        const matchingCols = cols.value.filter((col) => matcher.collectionRegex.test(col.title));
        const colChildren = await Promise.all(
          matchingCols.map(async (col) => {
            const childrenJson = await this.requestJson<{
              MediaContainer?: { Metadata?: RawPlexMetadata[] };
            }>(`/library/collections/${encodeURIComponent(col.ratingKey)}/children`).catch(
              (): { MediaContainer?: { Metadata?: RawPlexMetadata[] } } => ({
                MediaContainer: { Metadata: [] }
              })
            );
            return asArray<RawPlexMetadata>(childrenJson.MediaContainer?.Metadata)
              .map(normalizeSummary)
              .filter((item) => item.type === sec.type);
          })
        );
        for (const items of colChildren) {
          addUnique(items);
        }

        if (matcher.genreNames.length > 0) {
          const secGenres = await this.getSectionGenresDirect(sec.key).catch(() => []);
          const keys = secGenres
            .filter((g) => matcher.genreNames.includes(g.title.trim().toLowerCase()))
            .map((g) => g.key);
          matchingGenreKeysBySec.set(sec.key, keys);
        }
      })
    );

    const collectPass = async (unwatchedOnly: boolean) => {
      await Promise.all(
        targetSections.map(async (sec) => {
          const genreKeys = matchingGenreKeysBySec.get(sec.key) ?? [];
          const [genreBatches, scanned] = await Promise.all([
            Promise.all(
              genreKeys.map((genreKey) =>
                this.getSectionItems(sec.key, {
                  start: 0,
                  size: 120,
                  sort: 'audienceRating:desc',
                  genreKey,
                  unwatchedOnly
                }).catch(() => ({ items: [] as MediaSummary[], totalSize: 0 }))
              )
            ),
            this.getSectionItems(sec.key, {
              start: 0,
              size: 400,
              sort: 'audienceRating:desc',
              unwatchedOnly
            }).catch(() => ({ items: [] as MediaSummary[], totalSize: 0 }))
          ]);

          for (const batch of genreBatches) {
            addUnique(batch.items);
          }
          addUnique(scanned.items.filter(matchesItem));
        })
      );
    };

    await collectPass(opts.unwatchedOnly);

    if (opts.unwatchedOnly && results.length < Math.min(6, opts.deckSize)) {
      await collectPass(false);
    }

    return shuffleCopy(results).slice(0, opts.deckSize);
  }

  async getCuratedDeckCandidates(input: SoloDiscoverRequest): Promise<MediaSummary[]> {
    const sections = await this.getLibraries();
    const targetSections = sections.filter((s) => {
      if (input.libraryFilter === 'all') return true;
      if (input.libraryFilter === 'movie' || input.libraryFilter === 'show') {
        return s.type === input.libraryFilter;
      }
      return s.key === input.libraryFilter;
    });

    const seasonal = findSeasonalGenre(input.genre);
    if (seasonal) {
      return this.getSeasonalDeckCandidates(seasonal.id, targetSections, {
        unwatchedOnly: Boolean(input.unwatchedOnly),
        deckSize: input.deckSize
      });
    }

    const genres = input.genre ? await this.getGenres(input.libraryFilter) : [];
    const matchedGenre = input.genre
      ? genres.find((g) => g.title.toLowerCase() === input.genre!.toLowerCase())
      : undefined;

    const category = input.category || 'unwatched';
    const wantUnwatched =
      category === 'unwatched'
        ? true
        : category === 'comfort-rewatch'
          ? false
          : Boolean(input.unwatchedOnly);

    const fetchForSection = async (
      sec: PlexLibrarySection,
      opts: { sort: string; size: number; unwatchedOnly?: boolean; watchedOnly?: boolean }
    ) => {
      let genreKey: string | undefined;
      if (input.genre) {
        genreKey = matchedGenre?.keysBySection[sec.key];
        if (!genreKey) return [] as MediaSummary[];
      }
      const res = await this.getSectionItems(sec.key, {
        start: 0,
        size: opts.size,
        sort: opts.sort,
        genreKey,
        unwatchedOnly: opts.unwatchedOnly,
        watchedOnly: opts.watchedOnly
      }).catch(() => ({ items: [] as MediaSummary[], totalSize: 0 }));
      return res.items;
    };

    const rawPool: MediaSummary[] = [];

    for (const sec of targetSections) {
      switch (category) {
        case 'award-winning': {
          const topAudience = await fetchForSection(sec, {
            sort: 'audienceRating:desc',
            size: 120,
            unwatchedOnly: wantUnwatched
          });
          const topCritic =
            topAudience.length > 0
              ? topAudience
              : await fetchForSection(sec, {
                  sort: 'rating:desc',
                  size: 120,
                  unwatchedOnly: wantUnwatched
                });
          rawPool.push(...topCritic);
          break;
        }
        case 'popular-now': {
          const [recent, viewed, rated] = await Promise.all([
            fetchForSection(sec, {
              sort: 'addedAt:desc',
              size: 50,
              unwatchedOnly: wantUnwatched
            }),
            fetchForSection(sec, {
              sort: 'viewCount:desc',
              size: 50,
              unwatchedOnly: wantUnwatched
            }),
            fetchForSection(sec, {
              sort: 'audienceRating:desc',
              size: 40,
              unwatchedOnly: wantUnwatched
            })
          ]);
          rawPool.push(...recent.slice(0, 35), ...viewed.slice(0, 35), ...rated.slice(0, 30));
          break;
        }
        case 'short-sweet': {
          if (
            input.libraryFilter === 'all' &&
            sec.type !== 'movie' &&
            targetSections.some((t) => t.type === 'movie')
          ) {
            continue;
          }
          const candidates = await fetchForSection(sec, {
            sort: 'random',
            size: 150,
            unwatchedOnly: wantUnwatched
          });
          rawPool.push(...candidates);
          break;
        }
        case 'throwback': {
          const candidates = await fetchForSection(sec, {
            sort: 'audienceRating:desc',
            size: 150,
            unwatchedOnly: wantUnwatched
          });
          rawPool.push(...candidates);
          break;
        }
        case 'comfort-rewatch': {
          const watched = await fetchForSection(sec, {
            sort: 'lastViewedAt:asc',
            size: 120,
            watchedOnly: true
          });
          if (watched.length > 0) {
            rawPool.push(...watched);
          } else {
            rawPool.push(
              ...(await fetchForSection(sec, {
                sort: 'audienceRating:desc',
                size: 100
              }))
            );
          }
          break;
        }
        case 'wildcard':
        case 'unwatched':
        default: {
          rawPool.push(
            ...(await fetchForSection(sec, {
              sort: 'random',
              size: 100,
              unwatchedOnly: wantUnwatched
            }))
          );
          break;
        }
      }
    }

    const dedupedMap = new Map<string, MediaSummary>();
    for (const item of rawPool) {
      if (!dedupedMap.has(item.ratingKey)) {
        dedupedMap.set(item.ratingKey, item);
      }
    }
    let filtered = [...dedupedMap.values()];

    if (category === 'award-winning') {
      const acclaimed = filtered.filter((m) => (m.rating ?? 0) >= 7.5);
      if (acclaimed.length >= Math.min(6, input.deckSize)) {
        filtered = acclaimed;
      }
    } else if (category === 'short-sweet') {
      const hasShow =
        targetSections.length > 0 && targetSections.every((sec) => sec.type === 'show');
      const maxDurationMs = hasShow ? 45 * 60 * 1000 : 100 * 60 * 1000;
      const underCap = filtered.filter((m) => m.durationMs > 0 && m.durationMs <= maxDurationMs);
      if (underCap.length >= 4) {
        filtered = underCap;
      } else {
        const withDuration = filtered
          .filter((m) => m.durationMs > 0)
          .sort((a, b) => a.durationMs - b.durationMs);
        if (withDuration.length > 0) filtered = withDuration;
      }
    } else if (category === 'throwback') {
      const pre2010 = filtered.filter((m) => typeof m.year === 'number' && m.year <= 2010);
      if (pre2010.length >= 4) {
        filtered = pre2010;
      } else {
        const withYear = filtered
          .filter((m) => typeof m.year === 'number')
          .sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999));
        if (withYear.length > 0) filtered = withYear;
      }
    }

    if (filtered.length === 0 && wantUnwatched) {
      return this.getCuratedDeckCandidates({
        ...input,
        category: category === 'unwatched' ? 'wildcard' : category,
        unwatchedOnly: false
      });
    }

    return shuffleCopy(filtered).slice(0, input.deckSize);
  }

  async getRandomDeckCandidates(config: SwipeMatchConfig): Promise<MediaSummary[]> {
    if (config.category && config.category !== 'wildcard') {
      return this.getCuratedDeckCandidates({
        category: config.category,
        libraryFilter: config.libraryFilter,
        genre: config.genre,
        unwatchedOnly: config.unwatchedOnly,
        deckSize: config.deckSize
      });
    }

    const sections = await this.getLibraries();
    const targetSections = sections.filter((s) => {
      if (config.libraryFilter === 'all') return true;
      if (config.libraryFilter === 'movie' || config.libraryFilter === 'show') {
        return s.type === config.libraryFilter;
      }
      return s.key === config.libraryFilter;
    });

    const seasonal = findSeasonalGenre(config.genre);
    if (seasonal) {
      return this.getSeasonalDeckCandidates(seasonal.id, targetSections, {
        unwatchedOnly: config.unwatchedOnly,
        deckSize: config.deckSize
      });
    }

    const genres = config.genre ? await this.getGenres(config.libraryFilter) : [];
    const matchedGenre = config.genre
      ? genres.find((g) => g.title.toLowerCase() === config.genre!.toLowerCase())
      : undefined;

    const pool: MediaSummary[] = [];
    for (const sec of targetSections) {
      let genreKey: string | undefined;
      if (config.genre) {
        genreKey = matchedGenre?.keysBySection[sec.key];
        if (!genreKey) continue;
      }

      const res = await this.getSectionItems(sec.key, {
        start: 0,
        size: 100,
        sort: 'random',
        genreKey,
        unwatchedOnly: config.unwatchedOnly
      });
      pool.push(...res.items);
    }

    if (pool.length === 0 && config.unwatchedOnly) {
      return this.getRandomDeckCandidates({ ...config, unwatchedOnly: false });
    }

    const deduped = new Map<string, MediaSummary>();
    for (const item of pool) {
      if (!deduped.has(item.ratingKey)) {
        deduped.set(item.ratingKey, item);
      }
    }

    return shuffleCopy([...deduped.values()]).slice(0, config.deckSize);
  }

  async fetchArtwork(
    plexPath: string,
    width = 500,
    height = 750
  ): Promise<{ contentType: string; buffer: Buffer } | null> {
    if (!plexPath.startsWith('/')) return null;

    const caches = getScopedCaches(this.fetchFn);
    const cacheKey = `${this.baseUrl}|${plexPath}|${width}x${height}`;
    const now = Date.now();
    const cached = caches.artwork.get(cacheKey);
    if (cached) {
      if (cached.expiresAt > now) {
        // Refresh LRU recency
        caches.artwork.delete(cacheKey);
        caches.artwork.set(cacheKey, cached);
        return { contentType: cached.contentType, buffer: cached.buffer };
      }
      caches.artwork.delete(cacheKey);
      caches.artworkBytes = Math.max(0, caches.artworkBytes - cached.buffer.byteLength);
    }

    const params = new URLSearchParams({
      url: plexPath,
      width: String(width),
      height: String(height),
      minSize: '1',
      upscale: '1'
    });
    const res = await this.requestRaw(`/photo/:/transcode?${params.toString()}`, {}, 10_000);
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || 'image/jpeg';
    const arr = await res.arrayBuffer();
    const buffer = Buffer.from(arr);

    if (buffer.byteLength <= 2 * 1024 * 1024) {
      while (
        caches.artwork.size >= ARTWORK_CACHE_MAX_ENTRIES ||
        (caches.artworkBytes + buffer.byteLength > ARTWORK_CACHE_MAX_BYTES &&
          caches.artwork.size > 0)
      ) {
        const oldestKey = caches.artwork.keys().next().value;
        if (!oldestKey) break;
        const oldest = caches.artwork.get(oldestKey);
        caches.artwork.delete(oldestKey);
        if (oldest) {
          caches.artworkBytes = Math.max(0, caches.artworkBytes - oldest.buffer.byteLength);
        }
      }
      caches.artwork.set(cacheKey, {
        contentType,
        buffer,
        expiresAt: now + ARTWORK_CACHE_TTL_MS
      });
      caches.artworkBytes += buffer.byteLength;
    }

    return { contentType, buffer };
  }
}
