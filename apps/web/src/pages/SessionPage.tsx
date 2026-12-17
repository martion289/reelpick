import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  MediaSummary,
  PlexGenre,
  PlexLibrarySection,
  SoloDeckCategory,
  SwipeMatchConfig
} from '@reelpick/shared';
import { findSeasonalGenre, SOLO_DECK_CATEGORIES } from '@reelpick/shared';
import {
  ArrowLeft,
  Check,
  Crown,
  ExternalLink,
  Flame,
  Loader2,
  QrCode,
  SlidersHorizontal,
  Sparkles,
  Swords,
  UserMinus,
  Users,
  X
} from 'lucide-react';
import { api } from '../lib/api.js';
import { formatMediaSubtitle, getRoomArtworkUrl } from '../lib/format.js';
import { getPlexNativeAppUrl, getPlexWebUrl, isMobileClient } from '../lib/mediaLinks.js';
import { useRoomSocket } from '../hooks/useRoomSocket.js';
import { DeckBuilderControls } from '../components/Room/DeckBuilderControls.js';
import { FestiveOverlay } from '../components/Room/FestiveOverlay.js';
import { InviteModal } from '../components/Room/InviteModal.js';
import { KnockoutArena } from '../components/Room/KnockoutArena.js';
import { SwipeDeckStage } from '../components/Room/SwipeDeckStage.js';

interface SessionPageProps {
  roomCode: string;
  onBackHome: () => void;
  onRequireJoin: () => void;
}

type SessionView = 'swipe' | 'shortlist' | 'knockout';

export function SessionPage({ roomCode, onBackHome, onRequireJoin }: SessionPageProps) {
  const {
    connected,
    snapshot,
    selfParticipantId,
    selfRole,
    notices,
    swipeMatchBanner,
    kickedReason,
    socketError,
    sendEvent
  } = useRoomSocket(roomCode, true);

  const [view, setView] = useState<SessionView>('swipe');
  const [inviteOpen, setInviteOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    if (params.get('invite') === '1') {
      params.delete('invite');
      const qs = params.toString();
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`
      );
      return true;
    }
    return false;
  });
  const [participantsOpen, setParticipantsOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Host deck-builder sheet state
  const [sections, setSections] = useState<PlexLibrarySection[]>([]);
  const [genres, setGenres] = useState<PlexGenre[]>([]);
  const [loadingGenres, setLoadingGenres] = useState(false);
  const [category, setCategory] = useState<SoloDeckCategory>('unwatched');
  const [libraryFilter, setLibraryFilter] = useState<string>('movie');
  const [selectedGenre, setSelectedGenre] = useState<string>('');
  const [unwatchedOnly, setUnwatchedOnly] = useState<boolean>(true);
  const [deckSize, setDeckSize] = useState<number>(20);
  const [startingDeck, setStartingDeck] = useState(false);

  const lastDeckIdRef = useRef<string | null>(null);
  const lastHadKnockoutRef = useRef(false);
  const wasFiltersOpenRef = useRef(false);

  const swipeMatch = snapshot?.swipeMatch ?? null;

  // Sync draft deck builder fields with active session config when Host opens Deck sheet
  useEffect(() => {
    const justOpened = filtersOpen && !wasFiltersOpenRef.current;
    wasFiltersOpenRef.current = filtersOpen;
    if (!justOpened || !swipeMatch) return;
    setCategory(swipeMatch.config.category ?? 'unwatched');
    setLibraryFilter(
      swipeMatch.config.libraryFilter === 'all' ? 'movie' : swipeMatch.config.libraryFilter
    );
    setSelectedGenre(swipeMatch.config.genre ?? '');
    setUnwatchedOnly(swipeMatch.config.unwatchedOnly);
    setDeckSize(swipeMatch.config.deckSize);
  }, [filtersOpen, swipeMatch]);

  useEffect(() => {
    if (!filtersOpen || selfRole !== 'host') return;
    api
      .getLibraries()
      .then((r) => {
        setSections(r.sections);
        setLibraryFilter((prev) => {
          if (prev === 'movie' && !r.sections.some((s) => s.type === 'movie')) {
            if (r.sections.some((s) => s.type === 'show')) return 'show';
          }
          return prev;
        });
      })
      .catch(() => undefined);
  }, [filtersOpen, selfRole]);

  useEffect(() => {
    if (!filtersOpen || selfRole !== 'host') return;
    setLoadingGenres(true);
    api
      .getGenres(libraryFilter)
      .then((r) => {
        setGenres(r.genres);
        setSelectedGenre((prev) =>
          prev && !findSeasonalGenre(prev) && !r.genres.some((g) => g.title === prev) ? '' : prev
        );
      })
      .catch(() => setGenres([]))
      .finally(() => setLoadingGenres(false));
  }, [filtersOpen, selfRole, libraryFilter]);

  useEffect(() => {
    if (!swipeMatch) {
      setStartingDeck(false);
      setView('swipe');
      lastDeckIdRef.current = null;
      lastHadKnockoutRef.current = false;
      return;
    }

    const deckChanged = lastDeckIdRef.current !== null && lastDeckIdRef.current !== swipeMatch.id;
    lastDeckIdRef.current = swipeMatch.id;
    if (deckChanged) {
      setStartingDeck(false);
      setFiltersOpen(false);
      lastHadKnockoutRef.current = Boolean(swipeMatch.knockout);
      setView(swipeMatch.knockout ? 'knockout' : 'swipe');
      return;
    }

    const hasKnockout = Boolean(swipeMatch.knockout);
    if (hasKnockout && !lastHadKnockoutRef.current) {
      lastHadKnockoutRef.current = true;
      setView('knockout');
    } else if (!hasKnockout) {
      lastHadKnockoutRef.current = false;
      if (swipeMatch.status === 'finished') {
        setView('shortlist');
      }
    }
  }, [swipeMatch?.id, swipeMatch?.status, Boolean(swipeMatch?.knockout)]);

  const orderedDeck = useMemo(() => {
    if (!swipeMatch) return [];
    const byKey = new Map(swipeMatch.deck.map((d) => [d.ratingKey, d]));
    const keys = snapshot?.selfSwipeOrder ?? swipeMatch.deck.map((d) => d.ratingKey);
    return keys.map((k) => byKey.get(k)).filter((m): m is MediaSummary => Boolean(m));
  }, [swipeMatch, snapshot?.selfSwipeOrder]);

  const swipedSet = useMemo(
    () => new Set(snapshot?.selfSwipedKeys ?? []),
    [snapshot?.selfSwipedKeys]
  );

  const remainingCards = useMemo(
    () => orderedDeck.filter((c) => !swipedSet.has(c.ratingKey)),
    [orderedDeck, swipedSet]
  );

  const matchedItems = useMemo(() => {
    if (!swipeMatch) return [];
    const byKey = new Map(swipeMatch.deck.map((d) => [d.ratingKey, d]));
    return swipeMatch.matchedRatingKeys
      .map((k) => byKey.get(k))
      .filter((m): m is MediaSummary => Boolean(m));
  }, [swipeMatch]);

  const closeCallItems = useMemo(() => {
    if (!swipeMatch) return [];
    const matchSet = new Set(swipeMatch.matchedRatingKeys);
    return swipeMatch.deck
      .filter((item) => !matchSet.has(item.ratingKey))
      .map((item) => ({
        item,
        likes: swipeMatch.likesByRatingKey[item.ratingKey]?.length ?? 0
      }))
      .filter((entry) => entry.likes > 0)
      .sort((a, b) => b.likes - a.likes)
      .slice(0, 8);
  }, [swipeMatch]);

  const knockoutCandidates = useMemo(() => {
    if (matchedItems.length >= 2) return matchedItems;
    if (closeCallItems.length >= 2) return closeCallItems.map((c) => c.item);
    return matchedItems;
  }, [matchedItems, closeCallItems]);

  const unfinishedParticipants = useMemo(() => {
    if (!snapshot || !swipeMatch || swipeMatch.deck.length === 0) return [];
    return snapshot.participants.filter(
      (p) => (swipeMatch.progressByParticipantId[p.id] ?? 0) < swipeMatch.deck.length
    );
  }, [snapshot, swipeMatch]);

  const handleVote = useCallback(
    (ratingKey: string, decision: 'yes' | 'no') => {
      sendEvent({ type: 'swipe:vote', ratingKey, decision });
    },
    [sendEvent]
  );

  const handleStartNewDeck = () => {
    setStartingDeck(true);
    const config: SwipeMatchConfig = {
      category: selectedGenre ? 'wildcard' : category,
      libraryFilter,
      genre: selectedGenre || null,
      unwatchedOnly,
      deckSize
    };
    sendEvent({ type: 'swipe:start', config });
    setFiltersOpen(false);
    setView('swipe');
  };

  const handleOpenKnockout = () => {
    if (swipeMatch && !swipeMatch.knockout) {
      sendEvent({ type: 'swipe:knockoutStart' });
    }
    setView('knockout');
  };

  const activeTopicLabel = swipeMatch?.config.genre
    ? swipeMatch.config.genre
    : SOLO_DECK_CATEGORIES.find((c) => c.id === swipeMatch?.config.category)?.label || 'Swipe Deck';
  const activeFormatPrefix = swipeMatch
    ? swipeMatch.config.libraryFilter === 'show' ||
      sections.find((s) => s.key === swipeMatch.config.libraryFilter)?.type === 'show'
      ? 'TV · '
      : swipeMatch.config.libraryFilter === 'all'
        ? ''
        : 'Films · '
    : '';
  const activeCategoryLabel = `${activeFormatPrefix}${activeTopicLabel}`;

  if (kickedReason || socketError) {
    return (
      <div className="min-h-screen bg-[#07080A] text-[#F5F7FA] flex items-center justify-center p-5">
        <div className="w-full max-w-md rounded-2xl bg-[#101216] border border-white/12 p-6 text-center space-y-4">
          <h1 className="font-display text-lg font-bold text-[#F5F7FA]">
            {kickedReason ? 'Removed from Session' : 'Session Ended'}
          </h1>
          <p className="text-sm text-[#98A0B0]">{kickedReason || socketError}</p>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            {!kickedReason && (
              <button
                type="button"
                onClick={onRequireJoin}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#F5F7FA] text-[#07080A] text-xs font-bold hover:bg-white transition"
              >
                Rejoin Session
              </button>
            )}
            <button
              type="button"
              onClick={onBackHome}
              className="flex-1 py-2.5 px-4 rounded-xl bg-[#181B22] border border-white/10 text-xs font-semibold text-[#F5F7FA] hover:border-white/30 transition"
            >
              Back to Picker
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="min-h-screen bg-[#07080A] flex items-center justify-center text-[#98A0B0] gap-2.5 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-[#F5F7FA]" />
        <span>Joining {roomCode}…</span>
      </div>
    );
  }

  const isMobile = isMobileClient();

  const everyoneFinishedSwiping = Boolean(
    swipeMatch &&
      swipeMatch.deck.length > 0 &&
      snapshot &&
      snapshot.participants.length > 0 &&
      unfinishedParticipants.length === 0
  );

  const knockoutLive = Boolean(swipeMatch?.knockout);
  const canStartKnockout =
    knockoutLive || (everyoneFinishedSwiping && knockoutCandidates.length >= 2);

  const isChristmasActive =
    findSeasonalGenre(swipeMatch?.config.genre)?.id === 'christmas' ||
    (filtersOpen && findSeasonalGenre(selectedGenre)?.id === 'christmas');

  return (
    <div className="relative h-[100dvh] bg-[#07080A] text-[#F5F7FA] flex flex-col overflow-hidden">
      <FestiveOverlay active={isChristmasActive} />

      {/* Slim 52px Translucent Top Bar */}
      <header className="relative z-30 h-13 px-3 sm:px-5 border-b border-white/8 bg-[#07080A]/90 backdrop-blur-md flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBackHome}
            aria-label="Back to ReelPick"
            className="p-1.5 rounded-lg text-[#98A0B0] hover:text-[#F5F7FA] hover:bg-[#101216] transition shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <img src="/favicon.svg" alt="ReelPick" className="w-6 h-6 rounded-md shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  connected ? 'bg-[#22C55E]' : 'bg-[#F43F5E] animate-pulse'
                }`}
              />
              <span className="font-display text-sm font-bold tracking-tight text-[#F5F7FA] truncate">
                {snapshot.name}
              </span>
            </div>
          </div>
          {swipeMatch && (
            <span className="hidden md:inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#101216] border border-white/10 text-[11px] text-[#98A0B0] truncate max-w-[160px]">
              {activeCategoryLabel}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setParticipantsOpen(true)}
            aria-label="Connected participants"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#101216] border border-white/10 text-xs font-medium text-[#F5F7FA] hover:border-white/25 transition"
          >
            <Users className="w-3.5 h-3.5 text-[#22C55E]" />
            <span className="font-mono tabular-nums">{snapshot.participants.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setInviteOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F5F7FA] text-[#07080A] text-xs font-bold hover:bg-white transition"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Invite</span>
          </button>

          {selfRole === 'host' && (
            <button
              type="button"
              onClick={() => setFiltersOpen(true)}
              aria-label="New deck filters"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#101216] border border-white/10 text-xs font-medium text-[#98A0B0] hover:text-[#F5F7FA] hover:border-white/25 transition"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Deck</span>
            </button>
          )}
        </div>
      </header>

      {/* Progress Hairline during swiping */}
      {swipeMatch && view === 'swipe' && orderedDeck.length > 0 && (
        <div className="h-0.5 w-full bg-[#101216] shrink-0">
          <div
            className="h-full bg-[#F5F7FA] transition-[width] duration-300 ease-out"
            style={{
              width: `${Math.min(100, (swipedSet.size / orderedDeck.length) * 100)}%`
            }}
          />
        </div>
      )}

      {/* Session View Tabs */}
      {swipeMatch && (
        <div className="px-3 py-2 border-b border-white/8 bg-[#07080A] flex items-center justify-center shrink-0">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#101216] border border-white/10">
            <button
              type="button"
              onClick={() => setView('swipe')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition ${
                view === 'swipe'
                  ? 'bg-[#F5F7FA] text-[#07080A]'
                  : 'text-[#98A0B0] hover:text-[#F5F7FA]'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              <span>Swipe</span>
              {remainingCards.length > 0 && (
                <span className="font-mono text-[10px] opacity-75">({remainingCards.length})</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setView('shortlist')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition ${
                view === 'shortlist'
                  ? 'bg-[#F5F7FA] text-[#07080A]'
                  : 'text-[#98A0B0] hover:text-[#F5F7FA]'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
              <span>Shortlist</span>
              <span className="font-mono text-[10px] opacity-75">({matchedItems.length})</span>
            </button>

            <button
              type="button"
              disabled={!canStartKnockout}
              onClick={handleOpenKnockout}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition disabled:opacity-40 ${
                view === 'knockout'
                  ? 'bg-[#F5F7FA] text-[#07080A]'
                  : 'text-[#98A0B0] hover:text-[#F5F7FA]'
              }`}
            >
              <Swords className="w-3.5 h-3.5" />
              <span>1v1 Knockout</span>
              {knockoutLive ? (
                <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
              ) : knockoutCandidates.length >= 2 ? (
                <span className="font-mono text-[10px] opacity-75">
                  ({knockoutCandidates.length})
                </span>
              ) : null}
            </button>
          </div>
        </div>
      )}

      {/* Zero-Shrink Floating Match Banner & Room Notices */}
      {(swipeMatchBanner || notices.length > 0) && (
        <div className="pointer-events-none fixed top-[58px] inset-x-0 z-40 px-4 flex flex-col items-center gap-1.5">
          {swipeMatchBanner && (
            <button
              type="button"
              onClick={() => setView('shortlist')}
              className="pointer-events-auto inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#101216]/95 border border-[#22C55E]/60 shadow-xl backdrop-blur-md text-xs font-semibold text-[#22C55E] hover:bg-[#181B22] transition"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-[260px]">
                Unanimous Match: {swipeMatchBanner.title}
              </span>
            </button>
          )}
          {notices.slice(-1).map((n) => (
            <div
              key={n.id}
              className={`pointer-events-auto px-3 py-1 rounded-full border shadow-lg backdrop-blur-md text-[11px] font-medium ${
                n.level === 'warning'
                  ? 'bg-[#101216]/95 border-[#F43F5E]/50 text-[#F43F5E]'
                  : 'bg-[#101216]/95 border-white/15 text-[#C6CCD8]'
              }`}
            >
              {n.message}
            </div>
          ))}
        </div>
      )}

      {/* Main Canvas */}
      {!swipeMatch ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#101216] border border-white/10 flex items-center justify-center text-[#F5F7FA]">
            <Flame className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-sm">
            <h1 className="font-display text-lg font-bold text-[#F5F7FA]">No active swipe deck</h1>
            <p className="text-sm text-[#98A0B0]">
              {selfRole === 'host'
                ? 'Deal a deck to start swiping across every connected phone.'
                : 'Waiting for the host to deal a swipe deck…'}
            </p>
          </div>
          {selfRole === 'host' && (
            <button
              type="button"
              onClick={() => setFiltersOpen(true)}
              className="px-4 py-2.5 rounded-xl bg-[#F5F7FA] text-[#07080A] text-xs font-bold hover:bg-white transition"
            >
              Deal Swipe Deck
            </button>
          )}
        </div>
      ) : view === 'knockout' ? (
        <div className="flex-1 min-h-0 flex flex-col max-w-3xl w-full mx-auto">
          <KnockoutArena
            candidates={swipeMatch.knockout ? [] : knockoutCandidates}
            roomCode={roomCode}
            serverMachineId={snapshot.serverMachineId}
            serverName={snapshot.serverName}
            subtitle={
              matchedItems.length >= 2
                ? `${matchedItems.length} unanimous group matches`
                : `${knockoutCandidates.length} top liked picks`
            }
            syncedKnockout={swipeMatch.knockout ?? null}
            participants={snapshot.participants}
            selfParticipantId={selfParticipantId}
            selfRole={selfRole}
            onSyncedVote={(ratingKey) => sendEvent({ type: 'swipe:knockoutVote', ratingKey })}
            onSyncedTieBreak={(mode, ratingKey) =>
              sendEvent({ type: 'swipe:knockoutTieBreak', mode, ratingKey })
            }
            onRestart={selfRole === 'host' ? () => setFiltersOpen(true) : undefined}
            restartLabel="Deal New Deck"
          />
        </div>
      ) : view === 'shortlist' ? (
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
          <div className="max-w-2xl mx-auto space-y-5">
            {canStartKnockout ? (
              <div className="rounded-2xl bg-[#101216] border border-white/15 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="font-display text-sm font-bold text-[#F5F7FA]">
                    {knockoutLive ? '1v1 Knockout in progress' : 'Ready to pick tonight’s winner'}
                  </p>
                  <p className="text-xs text-[#98A0B0]">
                    Narrow {knockoutCandidates.length} contenders head-to-head across everyone’s phone.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleOpenKnockout}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#F5F7FA] text-[#07080A] text-xs font-bold hover:bg-white transition shrink-0"
                >
                  <Swords className="w-4 h-4" />
                  <span>{knockoutLive ? 'Open 1v1 Knockout' : 'Start 1v1 Knockout'}</span>
                </button>
              </div>
            ) : !everyoneFinishedSwiping && unfinishedParticipants.length > 0 ? (
              <div className="rounded-2xl bg-[#101216] border border-white/10 p-4 space-y-2">
                <p className="font-display text-sm font-bold text-[#F5F7FA]">
                  1v1 Knockout unlocks once everyone finishes
                </p>
                <p className="text-xs text-[#98A0B0]">
                  Still swiping:{' '}
                  {unfinishedParticipants
                    .map(
                      (p) =>
                        `${p.name} (${swipeMatch.progressByParticipantId[p.id] ?? 0}/${swipeMatch.deck.length})`
                    )
                    .join(', ')}
                </p>
              </div>
            ) : null}

            <div className="space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#98A0B0] flex items-center gap-1.5">
                <Crown className="w-3.5 h-3.5 text-[#22C55E]" />
                Unanimous Matches ({matchedItems.length})
              </h2>
              {matchedItems.length === 0 ? (
                <div className="p-4 rounded-xl bg-[#101216] border border-white/10 text-xs text-[#98A0B0]">
                  No unanimous matches yet — keep swiping or check Close Calls below.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {matchedItems.map((item) => {
                    const thumb = getRoomArtworkUrl(roomCode, item.thumb, 240, 360);
                    const href = snapshot.serverMachineId
                      ? isMobile
                        ? getPlexNativeAppUrl(snapshot.serverMachineId, item.ratingKey, item.type)
                        : getPlexWebUrl(snapshot.serverMachineId, item.ratingKey)
                      : null;
                    return (
                      <div
                        key={item.ratingKey}
                        className="flex items-center gap-3 p-3 rounded-xl bg-[#101216] border border-white/10"
                      >
                        {thumb && (
                          <img
                            src={thumb}
                            alt={item.title}
                            className="w-11 h-16 object-cover rounded-lg shrink-0 bg-[#07080A]"
                          />
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-[#F5F7FA] truncate">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-[#98A0B0] truncate">
                            {formatMediaSubtitle(item)}
                          </p>
                        </div>
                        {href && (
                          <a
                            href={href}
                            target={isMobile ? undefined : '_blank'}
                            rel={isMobile ? undefined : 'noreferrer'}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#181B22] border border-white/10 text-[11px] font-semibold text-[#F5F7FA] hover:border-white/30 shrink-0"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Open</span>
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {closeCallItems.length > 0 && (
              <div className="space-y-2.5">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#98A0B0]">
                  Close Calls ({closeCallItems.length})
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {closeCallItems.map(({ item, likes }) => {
                    const thumb = getRoomArtworkUrl(roomCode, item.thumb, 240, 360);
                    return (
                      <div
                        key={item.ratingKey}
                        className="flex items-center gap-3 p-3 rounded-xl bg-[#101216] border border-white/10"
                      >
                        {thumb && (
                          <img
                            src={thumb}
                            alt={item.title}
                            className="w-10 h-14 object-cover rounded-lg shrink-0 bg-[#07080A]"
                          />
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-[#F5F7FA] truncate">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-[#98A0B0] truncate">
                            {formatMediaSubtitle(item)}
                          </p>
                        </div>
                        <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#181B22] border border-white/10 text-[#C6CCD8] shrink-0">
                          {likes} like{likes === 1 ? '' : 's'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 w-full max-w-[440px] mx-auto flex flex-col">
          <SwipeDeckStage
            active={view === 'swipe' && !inviteOpen && !filtersOpen && !participantsOpen}
            sessionKey={swipeMatch.id}
            roomCode={roomCode}
            cardsRemaining={remainingCards}
            totalCount={orderedDeck.length}
            swipedCount={swipedSet.size}
            headerRightLabel={activeCategoryLabel}
            onVote={handleVote}
            footerSlot={
              <div className="w-full flex flex-col items-center justify-center">
                {knockoutLive ? (
                  <button
                    type="button"
                    onClick={handleOpenKnockout}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#F5F7FA] text-[#07080A] text-xs font-bold hover:bg-white transition"
                  >
                    <Swords className="w-4 h-4" />
                    <span>Jump to 1v1 Knockout →</span>
                  </button>
                ) : (
                  <p className="text-[11px] font-mono tabular-nums text-[#5C6475] text-center">
                    {matchedItems.length > 0
                      ? `${matchedItems.length} unanimous match${matchedItems.length === 1 ? '' : 'es'} • ${snapshot.participants.length - unfinishedParticipants.length}/${snapshot.participants.length} finished`
                      : `${snapshot.participants.length - unfinishedParticipants.length}/${snapshot.participants.length} phone${snapshot.participants.length === 1 ? '' : 's'} finished swiping`}
                  </p>
                )}
              </div>
            }
            emptyState={
              <div className="p-6 text-center space-y-4">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-[#101216] border border-white/10 flex items-center justify-center text-[#22C55E]">
                  <Check className="w-6 h-6" />
                </div>
                <div className="space-y-1.5 max-w-xs mx-auto">
                  <h2 className="font-display text-lg font-bold text-[#F5F7FA]">
                    You finished this deck
                  </h2>
                  {!everyoneFinishedSwiping && !knockoutLive ? (
                    <p className="text-xs text-[#98A0B0]">
                      Waiting for{' '}
                      {unfinishedParticipants
                        .map(
                          (p) =>
                            `${p.name} (${swipeMatch.progressByParticipantId[p.id] ?? 0}/${swipeMatch.deck.length})`
                        )
                        .join(', ')}{' '}
                      to finish swiping…
                    </p>
                  ) : (
                    <p className="text-xs text-[#98A0B0]">
                      {matchedItems.length > 0
                        ? `${matchedItems.length} unanimous match${matchedItems.length === 1 ? '' : 'es'} found across ${snapshot.participants.length} phone${snapshot.participants.length === 1 ? '' : 's'}.`
                        : 'Everyone finished — check the Shortlist or start a 1v1 Knockout with the group’s top likes.'}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {canStartKnockout && (
                    <button
                      type="button"
                      onClick={handleOpenKnockout}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F5F7FA] text-[#07080A] text-xs font-bold hover:bg-white transition"
                    >
                      <Swords className="w-4 h-4" />
                      <span>Start 1v1 Knockout</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setView('shortlist')}
                    className="px-4 py-2.5 rounded-xl bg-[#181B22] border border-white/10 text-xs font-semibold text-[#F5F7FA] hover:border-white/30 transition"
                  >
                    View Shortlist
                  </button>
                  {selfRole === 'host' && (
                    <button
                      type="button"
                      onClick={() => setFiltersOpen(true)}
                      className="px-4 py-2.5 rounded-xl bg-[#101216] border border-white/10 text-xs font-semibold text-[#98A0B0] hover:text-[#F5F7FA] transition"
                    >
                      Deal New Deck
                    </button>
                  )}
                </div>
              </div>
            }
          />
        </div>
      )}

      {/* Invite QR Modal */}
      <InviteModal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        roomCode={snapshot.code}
        roomName={snapshot.name}
        hasPin={snapshot.hasPin}
        participants={snapshot.participants}
      />

      {/* Connected Participants Popover Sheet */}
      {participantsOpen && (
        <div
          onClick={() => setParticipantsOpen(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl bg-[#101216] border border-white/12 overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-white/8 flex items-center justify-between">
              <span className="font-display text-sm font-bold text-[#F5F7FA]">
                Phones Joined ({snapshot.participants.length})
              </span>
              <button
                type="button"
                onClick={() => setParticipantsOpen(false)}
                className="p-1.5 rounded-lg text-[#98A0B0] hover:text-[#F5F7FA]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2 max-h-72 overflow-y-auto">
              {snapshot.participants.map((p) => {
                const progress = swipeMatch?.progressByParticipantId[p.id] ?? 0;
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#07080A] border border-white/10"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] shrink-0" />
                        <span className="text-xs font-semibold text-[#F5F7FA] truncate">
                          {p.name}
                        </span>
                        {p.role === 'host' && (
                          <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-white/10 text-[#C6CCD8]">
                            Host
                          </span>
                        )}
                      </div>
                      {swipeMatch && (
                        <p className="text-[11px] text-[#98A0B0] mt-0.5">
                          Swiped {progress} / {swipeMatch.deck.length}
                        </p>
                      )}
                    </div>
                    {selfRole === 'host' && p.id !== selfParticipantId && (
                      <button
                        type="button"
                        onClick={() => sendEvent({ type: 'room:kick', participantId: p.id })}
                        aria-label={`Remove ${p.name}`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#F43F5E]/15 text-[#F43F5E] text-[11px] font-medium hover:bg-[#F43F5E]/25 shrink-0"
                      >
                        <UserMinus className="w-3 h-3" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Host New Deck Sheet */}
      {filtersOpen && selfRole === 'host' && (
        <div
          onClick={() => setFiltersOpen(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[88dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-[#101216] border border-white/12 overflow-hidden"
          >
            <div className="px-4 py-3.5 border-b border-white/8 flex items-center justify-between shrink-0">
              <div>
                <h2 className="font-display text-sm font-bold text-[#F5F7FA]">New Session Deck</h2>
                <p className="text-[11px] text-[#98A0B0]">
                  Deals fresh shuffled cards to every phone
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                aria-label="Close deck filters"
                className="p-1.5 rounded-lg text-[#98A0B0] hover:text-[#F5F7FA] hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4">
              <DeckBuilderControls
                category={category}
                onCategoryChange={setCategory}
                libraryFilter={libraryFilter}
                onLibraryFilterChange={setLibraryFilter}
                selectedGenre={selectedGenre}
                onSelectedGenreChange={setSelectedGenre}
                unwatchedOnly={unwatchedOnly}
                onUnwatchedOnlyChange={setUnwatchedOnly}
                deckSize={deckSize}
                onDeckSizeChange={setDeckSize}
                sections={sections}
                genres={genres}
                loadingGenres={loadingGenres}
              />
            </div>

            <div className="p-4 border-t border-white/8 shrink-0 bg-[#101216]">
              <button
                type="button"
                disabled={startingDeck}
                onClick={handleStartNewDeck}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#F5F7FA] text-[#07080A] font-bold text-sm hover:bg-white disabled:opacity-50 transition"
              >
                {startingDeck ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Dealing deck…</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Deal Deck to Everyone</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
