'use client';

import React, { useEffect, useRef, useState, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Flag, Users, Play, Copy, Check, Bot, RotateCcw } from 'lucide-react';
import { useUserStore, selectTokens, selectUser } from '@/store/userStore';
import { useSettingsStore } from '@/store/settingsStore';
import { raceApi, type RaceRoomSnapshot } from '@/lib/api';
import { playKeySound } from '@/lib/soundEngine';

const BOT_WORDS = [
  'velocity', 'precision', 'keyboard', 'rhythm', 'signal', 'focus', 'sprint', 'steady',
  'cascade', 'balance', 'horizon', 'vector', 'method', 'system', 'crystal', 'anchor',
  'bridge', 'stride', 'pulse', 'craft', 'spark', 'clarity', 'matrix', 'cipher', 'tempo',
  'cadence', 'stream', 'voyage', 'summit', 'zenith',
];

function RaceContent() {
  const searchParams = useSearchParams();
  const tokens       = useUserStore(selectTokens);
  const user         = useUserStore(selectUser);
  const soundPack    = useSettingsStore((s) => s.soundPack);

  const [mode,       setMode]       = useState<'lobby' | 'room' | 'bot'>('lobby');
  const [joinCode,   setJoinCode]   = useState(searchParams.get('room') ?? '');
  const [guestName,  setGuestName]  = useState(user?.username ?? '');
  const [botWpm,     setBotWpm]     = useState(65);
  const [room,          setRoom]          = useState<RaceRoomSnapshot | null>(null);
  const [myPlayerId,    setMyPlayerId]    = useState<string>('');
  const [myPlayerToken, setMyPlayerToken] = useState<string>('');
  const [error,         setError]         = useState('');
  const [copied,        setCopied]        = useState(false);

  // Active race typing state
  const [typed,      setTyped]      = useState('');
  const [countdown,  setCountdown]  = useState<number | null>(null);
  const [botPct,     setBotPct]     = useState(0);
  const [raceStart,  setRaceStart]  = useState<number | null>(null);
  const [myStats,    setMyStats]    = useState({ wpm: 0, accuracy: 100, progress: 0, finished: false });
  const totalTypedRef      = useRef(0);
  const correctTypedRef    = useRef(0);
  const raceStartRef       = useRef<number | null>(null);
  const prevRoomStatusRef  = useRef<string | null>(null);
  const lastPostMsRef      = useRef(0);
  const pendingPostTimer   = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef           = useRef<HTMLInputElement>(null);

  const targetText = room ? room.words.join(' ') : BOT_WORDS.join(' ');

  const resetRaceInput = useCallback(() => {
    setTyped('');
    totalTypedRef.current   = 0;
    correctTypedRef.current = 0;
    setMyStats({ wpm: 0, accuracy: 100, progress: 0, finished: false });
    setBotPct(0);
    if (pendingPostTimer.current) {
      clearTimeout(pendingPostTimer.current);
      pendingPostTimer.current = null;
    }
  }, []);

  // Subscribe to SSE room stream when inside a multiplayer room (never re-subscribes on raceStart)
  useEffect(() => {
    if (mode !== 'room' || !room?.code) return;
    const roomCode = room.code;
    const es = new EventSource(raceApi.streamUrl(roomCode));
    es.onmessage = (ev) => {
      try {
        const snapshot = JSON.parse(ev.data) as RaceRoomSnapshot;
        const prevStatus = prevRoomStatusRef.current;
        prevRoomStatusRef.current = snapshot.status;
        setRoom(snapshot);
        setError('');

        // On rematch (countdown transition), reset ALL players' local state — not just the host
        if (snapshot.status === 'countdown' && prevStatus !== 'countdown') {
          resetRaceInput();
          raceStartRef.current = null;
          setRaceStart(null);
        }

        // Anchor race start to local clock (eliminates client/server clock skew)
        if (snapshot.status === 'racing' && !raceStartRef.current) {
          const localNow = Date.now();
          raceStartRef.current = localNow;
          setRaceStart(localNow);
          setTimeout(() => inputRef.current?.focus(), 20);
        }
      } catch { /* ignore */ }
    };
    es.onerror = () => {
      setError('Live race connection interrupted — attempting to reconnect or room expired.');
    };
    return () => es.close();
  }, [mode, room?.code, resetRaceInput]);

  // Countdown ticker for multiplayer room
  useEffect(() => {
    if (mode !== 'room' || room?.status !== 'countdown' || !room.countdownEndsAt) {
      setCountdown(null);
      return;
    }
    const id = setInterval(() => {
      const rem = Math.ceil((room.countdownEndsAt! - Date.now()) / 1000);
      setCountdown(rem > 0 ? rem : 0);
    }, 100);
    return () => clearInterval(id);
  }, [mode, room?.status, room?.countdownEndsAt]);

  // Ghost bot pacemaker interval for Solo Bot Race
  useEffect(() => {
    if (mode !== 'bot' || !raceStart || myStats.finished) return;
    const totalChars = targetText.length;
    const charsPerMs = (botWpm * 5) / 60_000;
    const id = setInterval(() => {
      const elapsed = Date.now() - raceStart;
      const pct = Math.min(100, Math.round(((elapsed * charsPerMs) / totalChars) * 100));
      setBotPct(pct);
    }, 100);
    return () => clearInterval(id);
  }, [mode, raceStart, botWpm, targetText.length, myStats.finished]);

  // Cleanup pending throttled progress timer on unmount
  useEffect(() => {
    return () => {
      if (pendingPostTimer.current) clearTimeout(pendingPostTimer.current);
    };
  }, []);

  const handleCreateRoom = async () => {
    setError('');
    try {
      const res = await raceApi.createRoom(
        { username: guestName.trim() || undefined, wordCount: 30 },
        tokens?.accessToken,
      );
      prevRoomStatusRef.current = res.room.status;
      setRoom(res.room);
      setMyPlayerId(res.player.id);
      setMyPlayerToken(res.player.token);
      resetRaceInput();
      raceStartRef.current = null;
      setRaceStart(null);
      setMode('room');
    } catch (err: any) {
      setError(err.message ?? 'Could not create room');
    }
  };

  const handleJoinRoom = async (codeOverride?: string) => {
    const code = (codeOverride ?? joinCode).trim().toUpperCase();
    if (!code) return;
    setError('');
    try {
      const res = await raceApi.joinRoom(
        code,
        { username: guestName.trim() || undefined },
        tokens?.accessToken,
      );
      prevRoomStatusRef.current = res.room.status;
      setRoom(res.room);
      setMyPlayerId(res.player.id);
      setMyPlayerToken(res.player.token);
      resetRaceInput();
      const startNow = res.room.status === 'racing' ? Date.now() : null;
      raceStartRef.current = startNow;
      setRaceStart(startNow);
      setMode('room');
    } catch (err: any) {
      setError(err.message ?? 'Room not found');
    }
  };

  const handleStartBotRace = () => {
    resetRaceInput();
    setRoom(null);
    setMode('bot');
    const now = Date.now();
    raceStartRef.current = now;
    setRaceStart(now);
    setTimeout(() => inputRef.current?.focus(), 40);
  };

  const handleHostStart = async () => {
    if (!room) return;
    resetRaceInput();
    raceStartRef.current = null;
    setRaceStart(null);
    try {
      await raceApi.startRoom(room.code, myPlayerId, myPlayerToken, tokens?.accessToken);
    } catch (err: any) {
      setError(err.message ?? 'Failed to start race');
    }
  };

  const handleTypingChange = (nextVal: string) => {
    if (mode === 'room' && room?.status !== 'racing') return;
    if (myStats.finished) return;

    const prevLen = typed.length;
    if (nextVal.length > prevLen) {
      const added = nextVal.slice(prevLen);
      for (let i = 0; i < added.length; i++) {
        const expected = targetText[prevLen + i];
        const ok = added[i] === expected;
        totalTypedRef.current += 1;
        if (ok) correctTypedRef.current += 1;
        playKeySound(soundPack, ok);
      }
    }

    const clamped = nextVal.slice(0, targetText.length);
    setTyped(clamped);

    // Count contiguous matching prefix for race progress
    let matched = 0;
    while (matched < clamped.length && clamped[matched] === targetText[matched]) {
      matched++;
    }

    const startTs  = raceStartRef.current ?? Date.now();
    const minElap  = Math.max(0.02, (Date.now() - startTs) / 60_000);
    const wpm      = Math.min(300, Math.max(0, Math.round((matched / 5) / minElap)));
    const accuracy = totalTypedRef.current > 0
      ? Math.round((correctTypedRef.current / totalTypedRef.current) * 100)
      : 100;
    const progress = Math.round((matched / targetText.length) * 100);
    const finished = matched === targetText.length;

    setMyStats({ wpm, accuracy, progress, finished });

    if (mode === 'room' && room) {
      const sendProgress = () => {
        lastPostMsRef.current = Date.now();
        void raceApi.updateProgress(
          room.code,
          { playerId: myPlayerId, playerToken: myPlayerToken, progress, wpm, accuracy, finished },
          tokens?.accessToken,
        ).catch(() => {});
      };

      // Always flush immediately on finish; otherwise throttle to 220ms to prevent POST flooding
      if (finished || Date.now() - lastPostMsRef.current >= 220) {
        if (pendingPostTimer.current) {
          clearTimeout(pendingPostTimer.current);
          pendingPostTimer.current = null;
        }
        sendProgress();
      } else if (!pendingPostTimer.current) {
        pendingPostTimer.current = setTimeout(() => {
          pendingPostTimer.current = null;
          sendProgress();
        }, 220);
      }
    }
  };

  const copyInvite = () => {
    if (!room) return;
    const url = `${window.location.origin}/race?room=${room.code}`;
    void navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="w-full max-w-3xl mx-auto px-4 py-10 flex flex-col gap-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <Flag size={20} className="text-violet-light" />
            <h1 className="text-2xl font-semibold font-mono text-correct">Multiplayer Race</h1>
          </div>
          <p className="text-xs font-mono text-muted mt-1">
            Race friends in real-time private rooms or challenge a pacemaker ghost bot.
          </p>
        </div>

        {mode !== 'lobby' && (
          <button
            type="button"
            onClick={() => { setMode('lobby'); setRoom(null); setRaceStart(null); }}
            className="text-xs font-mono text-muted hover:text-correct border border-surface-3 px-3 py-1.5 rounded-lg"
          >
            ← Lobby
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-incorrect/10 border border-incorrect/30 text-incorrect text-xs font-mono">
          {error}
        </div>
      )}

      {mode === 'lobby' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Private Room Card */}
          <div className="rounded-2xl bg-surface-1 border border-surface-3 p-6 flex flex-col gap-4 shadow-card">
            <div className="flex items-center gap-2">
              <Users size={16} className="text-violet-light" />
              <h2 className="font-mono text-sm font-semibold text-correct">Live Multiplayer Room</h2>
            </div>

            {!user && (
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Display name (optional)"
                maxLength={24}
                className="rounded-lg bg-surface border border-surface-3 px-3 py-2 text-xs font-mono text-correct focus:outline-none focus:border-violet"
              />
            )}

            <button
              type="button"
              onClick={handleCreateRoom}
              className="classic-btn py-2.5 rounded-xl font-mono text-xs font-semibold"
            >
              Create Private Room
            </button>

            <div className="flex items-center gap-2 pt-2 border-t border-surface-2">
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="Room code (e.g. K7M9P2)"
                maxLength={8}
                className="flex-1 rounded-lg bg-surface border border-surface-3 px-3 py-2 text-xs font-mono text-correct uppercase focus:outline-none focus:border-violet"
              />
              <button
                type="button"
                onClick={() => handleJoinRoom()}
                className="px-4 py-2 rounded-lg bg-surface-2 border border-surface-3 text-xs font-mono text-correct hover:border-violet/40"
              >
                Join
              </button>
            </div>
          </div>

          {/* Solo Ghost Bot Card */}
          <div className="rounded-2xl bg-surface-1 border border-surface-3 p-6 flex flex-col gap-4 shadow-card">
            <div className="flex items-center gap-2">
              <Bot size={16} className="text-emerald-500" />
              <h2 className="font-mono text-sm font-semibold text-correct">Solo vs Ghost Bot</h2>
            </div>
            <p className="text-xs font-mono text-muted">
              Warm up against a steady pacemaker ghost at your target speed.
            </p>
            <div className="flex items-center gap-2">
              {[40, 65, 90, 120].map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setBotWpm(spd)}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-mono border transition-colors ${
                    botWpm === spd
                      ? 'bg-violet/20 border-violet/40 text-violet-light font-semibold'
                      : 'bg-surface border-surface-3 text-muted hover:text-correct'
                  }`}
                >
                  {spd} wpm
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleStartBotRace}
              className="mt-auto py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-600 dark:text-emerald-400 font-mono text-xs font-semibold hover:bg-emerald-500/25 transition-colors flex items-center justify-center gap-1.5"
            >
              <Play size={13} /> Start Bot Race
            </button>
          </div>
        </div>
      )}

      {(mode === 'room' || mode === 'bot') && (
        <div className="flex flex-col gap-5">
          {/* Room Header */}
          {mode === 'room' && room && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-1 border border-surface-3 px-4 py-3">
              <div className="flex items-center gap-3 font-mono text-xs">
                <span className="text-untyped">ROOM</span>
                <span className="px-2.5 py-1 rounded-md bg-violet/15 text-violet-light font-bold tracking-widest">
                  {room.code}
                </span>
                <button
                  type="button"
                  onClick={copyInvite}
                  className="flex items-center gap-1 text-muted hover:text-correct"
                >
                  {copied ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                  {copied ? 'Copied!' : 'Copy invite'}
                </button>
              </div>

              {room.hostId === myPlayerId && (room.status === 'waiting' || room.status === 'finished') && (
                <button
                  type="button"
                  onClick={handleHostStart}
                  className="classic-btn px-4 py-1.5 rounded-lg font-mono text-xs font-semibold flex items-center gap-1.5"
                >
                  <Play size={12} /> {room.status === 'finished' ? 'Race Again' : 'Start Race'}
                </button>
              )}
            </div>
          )}

          {/* Countdown Banner */}
          {countdown !== null && (
            <div className="text-center py-3 rounded-xl bg-violet/15 border border-violet/30 font-mono text-2xl font-bold text-violet-light">
              {countdown > 0 ? `Starting in ${countdown}…` : 'GO!'}
            </div>
          )}

          {/* Live Race Lanes */}
          <div className="rounded-2xl bg-surface-1 border border-surface-3 p-4 flex flex-col gap-3">
            {(mode === 'room' && room
              ? room.players
              : [
                  { id: 'me', username: user?.username ?? 'You', progress: myStats.progress, wpm: myStats.wpm, accuracy: myStats.accuracy, finished: myStats.finished },
                  { id: 'bot', username: `Ghost Bot (${botWpm} WPM)`, progress: botPct, wpm: botWpm, accuracy: 100, finished: botPct >= 100 },
                ]
            ).map((p) => (
              <div key={p.id} className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="font-semibold text-correct">
                    {p.username}
                    {'finishOrder' in p && p.finishOrder ? ` (#${p.finishOrder})` : ''}
                  </span>
                  <span className="text-muted tabular-nums">
                    {p.wpm} WPM · {p.accuracy}% · {p.progress}%
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-surface-2 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-150 ${
                      p.id === myPlayerId || p.id === 'me' ? 'bg-violet' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${p.progress}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Race Text Display */}
          <div
            onClick={() => inputRef.current?.focus()}
            className="rounded-2xl bg-surface-1 border border-surface-3 p-6 font-mono text-lg leading-relaxed select-none cursor-text"
          >
            {targetText.split('').map((ch, idx) => {
              let cls = 'text-untyped';
              if (idx < typed.length) {
                cls = typed[idx] === ch ? 'text-correct' : 'text-incorrect bg-incorrect/15 rounded-sm';
              } else if (idx === typed.length) {
                cls = 'text-violet underline decoration-2';
              }
              return <span key={idx} className={cls}>{ch}</span>;
            })}
          </div>

          <input
            ref={inputRef}
            type="text"
            value={typed}
            onChange={(e) => handleTypingChange(e.target.value)}
            onPaste={(e) => e.preventDefault()}
            disabled={myStats.finished || (mode === 'room' && room?.status !== 'racing')}
            placeholder={mode === 'room' && room?.status !== 'racing' ? 'Waiting for host to start…' : 'Type the passage above…'}
            className="w-full rounded-xl bg-surface-1 border border-surface-3 px-4 py-3 font-mono text-sm text-correct focus:outline-none focus:border-violet disabled:opacity-50"
          />

          {myStats.finished && mode === 'bot' && (
            <div className="flex items-center justify-between rounded-xl bg-violet/10 border border-violet/30 px-4 py-3 font-mono text-sm">
              <span className="font-semibold text-correct">
                {botPct < 100 ? '🏆 You beat the Ghost Bot!' : 'Bot finished first — rematch?'} ({myStats.wpm} WPM · {myStats.accuracy}%)
              </span>
              <button
                type="button"
                onClick={handleStartBotRace}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet text-white text-xs font-semibold"
              >
                <RotateCcw size={12} /> Rematch
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function RacePage() {
  return (
    <Suspense fallback={
      <div className="flex h-[calc(100dvh-52px)] items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-violet/40 border-t-violet animate-spin" />
      </div>
    }>
      <RaceContent />
    </Suspense>
  );
}
