import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ClientEvent,
  MediaSummary,
  ParticipantRole,
  RoomSnapshot,
  ServerEvent
} from '@reelpick/shared';

export interface RoomNotice {
  id: string;
  level: 'info' | 'warning';
  message: string;
}

export function useRoomSocket(roomCode: string, enabled: boolean) {
  const [connected, setConnected] = useState(false);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [selfParticipantId, setSelfParticipantId] = useState<string | null>(null);
  const [selfRole, setSelfRole] = useState<ParticipantRole>('guest');
  const [notices, setNotices] = useState<RoomNotice[]>([]);
  const [swipeMatchBanner, setSwipeMatchBanner] = useState<MediaSummary | null>(null);
  const [kickedReason, setKickedReason] = useState<string | null>(null);
  const [socketError, setSocketError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);

  const pushNotice = useCallback((level: 'info' | 'warning', message: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setNotices((prev) => [...prev.slice(-3), { id, level, message }]);
    setTimeout(() => {
      setNotices((prev) => prev.filter((n) => n.id !== id));
    }, 4500);
  }, []);

  const sendEvent = useCallback((event: ClientEvent) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(event));
    }
  }, []);

  useEffect(() => {
    if (!enabled || !roomCode) return;

    let cancelled = false;
    let reconnectAttempt = 0;
    let reconnectTimer: number | null = null;
    let keepAliveTimer: number | null = null;

    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const params = new URLSearchParams({ room: roomCode });
      const url = `${proto}//${window.location.host}/ws?${params.toString()}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) {
          ws.close();
          return;
        }
        reconnectAttempt = 0;
        setConnected(true);
        setSocketError(null);
      };

      ws.onmessage = (msg) => {
        let evt: ServerEvent;
        try {
          evt = JSON.parse(msg.data as string) as ServerEvent;
        } catch {
          return;
        }

        switch (evt.type) {
          case 'room:snapshot':
            setSnapshot(evt.snapshot);
            setSelfParticipantId(evt.selfParticipantId);
            setSelfRole(evt.selfRole);
            break;
          case 'room:participants':
            setSnapshot((prev) => (prev ? { ...prev, participants: evt.participants } : prev));
            break;
          case 'swipe:updated':
            setSnapshot((prev) =>
              prev
                ? {
                    ...prev,
                    swipeMatch: evt.swipeMatch,
                    selfSwipeOrder: evt.selfSwipeOrder ?? prev.selfSwipeOrder,
                    selfSwipedKeys: evt.selfSwipedKeys ?? prev.selfSwipedKeys
                  }
                : prev
            );
            break;
          case 'swipe:match':
            setSwipeMatchBanner(evt.media);
            window.setTimeout(() => {
              setSwipeMatchBanner((cur) => (cur?.ratingKey === evt.media.ratingKey ? null : cur));
            }, 3500);
            break;
          case 'room:kicked':
            setKickedReason(evt.reason);
            break;
          case 'room:notice':
            pushNotice(evt.level, evt.message);
            break;
          case 'error':
            pushNotice('warning', evt.message);
            break;
        }
      };

      ws.onclose = (closeEvt) => {
        if (keepAliveTimer !== null) {
          clearInterval(keepAliveTimer);
          keepAliveTimer = null;
        }
        setConnected(false);
        wsRef.current = null;

        if (cancelled) return;
        if (closeEvt.code === 4008 || closeEvt.code === 4009) {
          setKickedReason(closeEvt.reason || 'You were removed from this session.');
          return;
        }
        if (closeEvt.code === 4003 || closeEvt.code === 4004) {
          setSocketError(closeEvt.reason || 'Session access denied or expired.');
          return;
        }

        const delayMs = Math.min(8000, 750 * Math.pow(1.6, reconnectAttempt));
        reconnectAttempt += 1;
        reconnectTimer = window.setTimeout(connect, delayMs);
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (keepAliveTimer !== null) clearInterval(keepAliveTimer);
      if (reconnectTimer !== null) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [enabled, roomCode, pushNotice]);

  return {
    connected,
    snapshot,
    selfParticipantId,
    selfRole,
    notices,
    swipeMatchBanner,
    kickedReason,
    socketError,
    sendEvent
  };
}
