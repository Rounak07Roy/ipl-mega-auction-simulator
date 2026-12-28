"use client";

import React, { useCallback, useEffect, useRef, useState, use } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, Gavel, Loader2, Users } from "lucide-react";
import {
  PitchCondition,
  Player,
  PlayingXIConfig,
  ReactionEvent,
  RoomState,
  TeamId,
} from "@/lib/types";
import { getClientId } from "@/lib/client-id";
import { getNextBidAmount } from "@/lib/auction-utils";
import {
  addLocalChat,
  addLocalCustomPlayer,
  applyLocalBid,
  callLocalDuelToss,
  fastFinishLocal,
  fillLocalAIRival,
  loadLocalSoloRecord,
  LocalSoloRecord,
  lockLocalCustomSquad,
  lockLocalDuelXI,
  nextLocalDuelGame,
  passLocalLot,
  rematchLocalDuel,
  resetLocalDuel,
  respondLocalRTM,
  saveLocalSoloRecord,
  saveLocalXI,
  startLocalDuel,
  submitLocalRTMCounterRaise,
  tickLocalSoloRoom,
  toggleLocalPause,
  unlockLocalCustomSquad,
} from "@/lib/solo-local-engine";
import { PreAuctionLobby } from "@/components/PreAuctionLobby";
import { AuctionWarRoom } from "@/components/AuctionWarRoom";
import { PostAuctionHub } from "@/components/PostAuctionHub";
import { CustomSeriesBuilder } from "@/components/CustomSeriesBuilder";

export default function RoomPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code: rawCode } = use(params);
  const code = rawCode.toUpperCase();

  const [room, setRoom] = useState<RoomState | null>(null);
  const [isLocalSolo, setIsLocalSolo] = useState<boolean>(false);
  const [clientId, setClientId] = useState<string>("");
  const [playerName, setPlayerName] = useState<string>("");
  const [needsNamePrompt, setNeedsNamePrompt] = useState<boolean>(false);
  const [nameInput, setNameInput] = useState<string>("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [reactions, setReactions] = useState<ReactionEvent[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<"local" | "synced" | "slow">("synced");
  const [latencyMs, setLatencyMs] = useState<number>(0);

  const localRecordRef = useRef<LocalSoloRecord | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const hasRoomRef = useRef<boolean>(false);
  const actionSeqRef = useRef<number>(0);
  const bidLockRef = useRef<boolean>(false);
  const latestUpdatedAtRef = useRef<number>(0);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3200);
  }, []);

  // Hydrate Local Solo Room OR prefetched Multiplayer Room instantly (0ms!)
  useEffect(() => {
    const cid = getClientId();
    setClientId(cid);

    const localRec = loadLocalSoloRecord(code);
    if (localRec) {
      // Ensure clientId matches host so refresh keeps full control
      localRec.state.hostSocketId = cid;
      for (const t of Object.values(localRec.state.teams)) {
        if (t.controllerType === "human") t.socketId = cid;
      }
      localRecordRef.current = localRec;
      setIsLocalSolo(true);
      setConnectionStatus("local");
      hasRoomRef.current = true;
      setPlayerName(localRec.state.hostName);
      setRoom({ ...localRec.state });
      return;
    }

    try {
      const prefetched = sessionStorage.getItem(`ipl_room_prefetch_${code}`);
      if (prefetched) {
        const parsed = JSON.parse(prefetched) as RoomState;
        if (parsed?.code === code) {
          hasRoomRef.current = true;
          setRoom(parsed);
        }
        sessionStorage.removeItem(`ipl_room_prefetch_${code}`);
      }
    } catch {}

    const saved = localStorage.getItem("ipl_manager_name");
    if (saved && saved.trim()) {
      setPlayerName(saved.trim());
      setNameInput(saved.trim());
    } else {
      setNeedsNamePrompt(true);
    }
  }, [code]);

  // --- ZERO-LATENCY LOCAL SOLO ENGINE LOOP (100ms) ---
  useEffect(() => {
    if (!isLocalSolo) return;
    const id = setInterval(() => {
      const rec = localRecordRef.current;
      if (!rec) return;
      const changed = tickLocalSoloRoom(rec, Date.now());
      if (changed) {
        setRoom({ ...rec.state });
      }
    }, 100);
    return () => clearInterval(id);
  }, [isLocalSolo]);

  // --- MULTIPLAYER SERVER POLLING WITH 2.2s ABORT WATCHDOG & STALE-STATE GUARD ---
  const pollNow = useCallback(async () => {
    if (isLocalSolo || inFlightRef.current || bidLockRef.current) return;
    inFlightRef.current = true;
    const seqAtStart = actionSeqRef.current;
    const startedAt = Date.now();
    const controller = new AbortController();
    const abortTimer = setTimeout(() => controller.abort(), 2200);

    try {
      const qs = clientId ? `?clientId=${encodeURIComponent(clientId)}` : "";
      const res = await fetch(`/api/rooms/${code}${qs}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      clearTimeout(abortTimer);
      const elapsed = Date.now() - startedAt;
      setLatencyMs(elapsed);
      setConnectionStatus(elapsed > 1400 ? "slow" : "synced");

      const data = (await res.json()) as {
        ok: boolean;
        state?: RoomState;
        reactions?: ReactionEvent[];
        error?: string;
      };
      if (actionSeqRef.current !== seqAtStart) return;

      if (data.ok && data.state) {
        // Ignore out-of-order stale responses from slower concurrent Lambdas
        if (
          data.state.updatedAt &&
          data.state.updatedAt < latestUpdatedAtRef.current
        ) {
          return;
        }
        if (data.state.updatedAt) {
          latestUpdatedAtRef.current = data.state.updatedAt;
        }
        hasRoomRef.current = true;
        setRoom(data.state);
        if (Array.isArray(data.reactions)) {
          setReactions(data.reactions);
        }
      } else if (res.status === 404 && !hasRoomRef.current) {
        setErrorMsg(data.error || `Room ${code} not found.`);
      }
    } catch {
      clearTimeout(abortTimer);
      setConnectionStatus("slow");
    } finally {
      inFlightRef.current = false;
    }
  }, [code, clientId, isLocalSolo]);

  const sendAction = useCallback(
    async (action: string, extra: Record<string, unknown> = {}) => {
      if (!clientId || isLocalSolo) return;
      actionSeqRef.current += 1;
      const controller = new AbortController();
      const abortTimer = setTimeout(() => controller.abort(), 2500);
      const storedFriendCode =
        typeof window !== "undefined"
          ? localStorage.getItem("ipl_friend_code") || ""
          : "";
      try {
        const res = await fetch(`/api/rooms/${code}/action`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            action,
            clientId,
            playerName,
            ...(storedFriendCode ? { friendCode: storedFriendCode } : {}),
            ...extra,
          }),
        });
        clearTimeout(abortTimer);
        const data = (await res.json()) as {
          ok: boolean;
          state?: RoomState;
          reactions?: ReactionEvent[];
          error?: string;
          errorCode?: string;
        };

        if (data.errorCode === "NAME_TAKEN") {
          setNameError(
            data.error || "That manager name is already taken in this room."
          );
          setNameInput(playerName);
          setNeedsNamePrompt(true);
          return;
        }

        if (data.state) {
          if (data.state.updatedAt) {
            latestUpdatedAtRef.current = Math.max(
              latestUpdatedAtRef.current,
              data.state.updatedAt
            );
          }
          hasRoomRef.current = true;
          setRoom(data.state);
          setErrorMsg(null);
          setNameError(null);
          setConnectionStatus("synced");
        }
        if (Array.isArray(data.reactions)) {
          setReactions(data.reactions);
        }
        if (!data.ok && data.error) {
          if (action === "join" && !data.state) {
            setErrorMsg(data.error);
          } else {
            showToast(data.error);
          }
        }
      } catch {
        clearTimeout(abortTimer);
        setConnectionStatus("slow");
        if (action === "join" && !hasRoomRef.current) {
          setErrorMsg("Unable to connect to auction room.");
        } else {
          showToast("Connection hiccup — resyncing...");
        }
      }
    },
    [code, clientId, isLocalSolo, playerName, showToast]
  );

  // Initial multiplayer join
  useEffect(() => {
    if (isLocalSolo || !clientId || !playerName || needsNamePrompt) return;
    void sendAction("join");
  }, [isLocalSolo, clientId, playerName, needsNamePrompt, sendAction]);

  const roomPhase = room?.phase;
  const hasGavel = Boolean(room?.lastGavel);
  const rtmStage = room?.rtmState?.stage ?? null;
  const hasLiveDuel = Boolean(room?.liveDuel);

  // Sequential self-pacing polling (waits for previous poll to complete -> zero overlapping requests!)
  useEffect(() => {
    if (isLocalSolo || !clientId || !playerName || needsNamePrompt || errorMsg) {
      return;
    }

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const delayMs =
      roomPhase === "live"
        ? 350
        : roomPhase === "completed"
          ? hasLiveDuel
            ? 750
            : 2200
          : 1000;

    const loop = async () => {
      if (cancelled) return;
      await pollNow();
      if (!cancelled) {
        timerId = setTimeout(loop, delayMs);
      }
    };

    timerId = setTimeout(loop, delayMs);

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [
    isLocalSolo,
    code,
    clientId,
    playerName,
    needsNamePrompt,
    errorMsg,
    roomPhase,
    hasLiveDuel,
    pollNow,
  ]);

  // Smooth 100ms local countdown interpolation for multiplayer mode
  useEffect(() => {
    if (isLocalSolo || roomPhase !== "live" || hasGavel) return;
    const tick = setInterval(() => {
      setRoom((prev) => {
        if (!prev || prev.phase !== "live" || prev.lastGavel) return prev;
        if (prev.rtmState) {
          return {
            ...prev,
            rtmState: {
              ...prev.rtmState,
              timerRemainingMs: Math.max(0, prev.rtmState.timerRemainingMs - 100),
            },
          };
        }
        return {
          ...prev,
          timerRemainingMs: Math.max(0, prev.timerRemainingMs - 100),
        };
      });
    }, 100);
    return () => clearInterval(tick);
  }, [isLocalSolo, roomPhase, hasGavel, rtmStage]);

  const myTeamId: TeamId | null = room
    ? (Object.values(room.teams).find(
        (t) => t.controllerType === "human" && t.socketId === clientId
      )?.teamId ?? null)
    : null;

  // --- UNIFIED ACTION HANDLERS (0ms Local Solo OR Multiplayer HTTP) ---
  const handleBid = useCallback(
    async (teamId: TeamId) => {
      if (isLocalSolo) {
        const rec = localRecordRef.current;
        if (!rec) return;
        const res = applyLocalBid(rec, teamId, Date.now());
        if (!res.ok && res.error) showToast(res.error);
        else {
          saveLocalSoloRecord(rec);
          setRoom({ ...rec.state });
        }
        return;
      }

      if (!clientId || bidLockRef.current) return;
      bidLockRef.current = true;
      // Safety unlock after 1s max so polling can NEVER stall during a slow network round-trip
      const unlockTimer = setTimeout(() => {
        bidLockRef.current = false;
      }, 1000);
      setRoom((prev) => {
        if (
          !prev ||
          prev.phase !== "live" ||
          !prev.currentPlayer ||
          prev.lastGavel ||
          prev.rtmState ||
          prev.highestBidder === teamId
        ) {
          return prev;
        }
        const hadPrior = prev.highestBidder !== null;
        const nextBid = getNextBidAmount(
          prev.currentBid,
          prev.currentPlayer.basePrice,
          hadPrior
        );
        const fullMs = prev.settings.bidTimerSeconds * 1000;
        const nextRem =
          prev.settings.snipeProtection && hadPrior
            ? Math.max(prev.timerRemainingMs, Math.min(fullMs, 4000))
            : fullMs;
        return {
          ...prev,
          currentBid: nextBid,
          highestBidder: teamId,
          timerRemainingMs: nextRem,
        };
      });

      try {
        await sendAction("bid", { teamId });
      } finally {
        clearTimeout(unlockTimer);
        bidLockRef.current = false;
      }
    },
    [isLocalSolo, clientId, sendAction, showToast]
  );

  const handleRespondRTM = useCallback(
    (accept: boolean) => {
      if (isLocalSolo) {
        const rec = localRecordRef.current;
        if (!rec) return;
        respondLocalRTM(rec, accept, Date.now());
        saveLocalSoloRecord(rec);
        setRoom({ ...rec.state });
        return;
      }
      void sendAction("rtmRespond", { accept });
    },
    [isLocalSolo, sendAction]
  );

  const handleSubmitCounterRaise = useCallback(
    (amountLakhs: number | null) => {
      if (isLocalSolo) {
        const rec = localRecordRef.current;
        if (!rec) return;
        submitLocalRTMCounterRaise(rec, amountLakhs, Date.now());
        saveLocalSoloRecord(rec);
        setRoom({ ...rec.state });
        return;
      }
      void sendAction("rtmCounterRaise", { amountLakhs });
    },
    [isLocalSolo, sendAction]
  );

  const handleSendChat = useCallback(
    (text: string) => {
      if (isLocalSolo) {
        const rec = localRecordRef.current;
        if (!rec) return;
        addLocalChat(rec, playerName, myTeamId, text);
        setRoom({ ...rec.state });
        return;
      }
      void sendAction("chat", { text });
    },
    [isLocalSolo, playerName, myTeamId, sendAction]
  );

  const handleSendReaction = useCallback(
    (emoji: string) => {
      if (isLocalSolo) {
        const rx: ReactionEvent = {
          id: `rx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          emoji,
          senderName: playerName,
          teamId: myTeamId,
          timestamp: Date.now(),
        };
        setReactions((prev) => [...prev.slice(-5), rx]);
        setTimeout(() => {
          setReactions((prev) => prev.filter((x) => x.id !== rx.id));
        }, 3000);
        return;
      }
      void sendAction("reaction", { emoji, teamId: myTeamId });
    },
    [isLocalSolo, playerName, myTeamId, sendAction]
  );

  const handleTogglePause = useCallback(() => {
    if (isLocalSolo) {
      const rec = localRecordRef.current;
      if (!rec) return;
      toggleLocalPause(rec, Date.now());
      setRoom({ ...rec.state });
      return;
    }
    void sendAction("togglePause");
  }, [isLocalSolo, sendAction]);

  const handleSkipPlayer = useCallback(() => {
    if (isLocalSolo) {
      const rec = localRecordRef.current;
      if (!rec) return;
      passLocalLot(rec, Date.now());
      setRoom({ ...rec.state });
      return;
    }
    void sendAction("skip");
  }, [isLocalSolo, sendAction]);

  const handleFastFinish = useCallback(() => {
    if (isLocalSolo) {
      const rec = localRecordRef.current;
      if (!rec) return;
      fastFinishLocal(rec, Date.now());
      setRoom({ ...rec.state });
      return;
    }
    void sendAction("fastFinish");
  }, [isLocalSolo, sendAction]);

  const handleSaveXI = useCallback(
    (config: PlayingXIConfig) => {
      if (isLocalSolo) {
        const rec = localRecordRef.current;
        if (!rec) return;
        saveLocalXI(rec, config);
        setRoom({ ...rec.state });
        return;
      }
      void sendAction("saveXI", { config });
    },
    [isLocalSolo, sendAction]
  );

  const handleDuelStart = useCallback(
    (
      teamA: TeamId,
      teamB: TeamId,
      format: "single" | "bo3" | "bo5",
      pitchCondition: PitchCondition
    ) => {
      if (isLocalSolo) {
        const rec = localRecordRef.current;
        if (!rec) return;
        startLocalDuel(rec, teamA, teamB, format, pitchCondition);
        setRoom({ ...rec.state });
        return;
      }
      void sendAction("duelStart", { teamA, teamB, format, pitchCondition });
    },
    [isLocalSolo, sendAction]
  );

  const handleDuelLockXI = useCallback(
    (config: PlayingXIConfig) => {
      if (isLocalSolo) {
        const rec = localRecordRef.current;
        if (!rec) return;
        lockLocalDuelXI(rec, config);
        setRoom({ ...rec.state });
        return;
      }
      void sendAction("duelLockXI", { config });
    },
    [isLocalSolo, sendAction]
  );

  const handleDuelTossCall = useCallback(
    (decision: "bat" | "bowl") => {
      if (isLocalSolo) {
        const rec = localRecordRef.current;
        if (!rec) return;
        callLocalDuelToss(rec, decision);
        setRoom({ ...rec.state });
        return;
      }
      void sendAction("duelTossCall", { decision });
    },
    [isLocalSolo, sendAction]
  );

  const handleDuelNextGame = useCallback(
    (nextPitch?: PitchCondition) => {
      if (isLocalSolo) {
        const rec = localRecordRef.current;
        if (!rec) return;
        nextLocalDuelGame(rec, nextPitch);
        setRoom({ ...rec.state });
        return;
      }
      void sendAction("duelNextGame", { pitchCondition: nextPitch });
    },
    [isLocalSolo, sendAction]
  );

  const handleDuelRematch = useCallback(
    (format?: "single" | "bo3" | "bo5", pitch?: PitchCondition) => {
      if (isLocalSolo) {
        const rec = localRecordRef.current;
        if (!rec) return;
        rematchLocalDuel(rec, format, pitch);
        setRoom({ ...rec.state });
        return;
      }
      void sendAction("duelRematch", { format, pitchCondition: pitch });
    },
    [isLocalSolo, sendAction]
  );

  const handleDuelReset = useCallback(() => {
    if (isLocalSolo) {
      const rec = localRecordRef.current;
      if (!rec) return;
      resetLocalDuel(rec);
      setRoom({ ...rec.state });
      return;
    }
    void sendAction("duelReset");
  }, [isLocalSolo, sendAction]);

  const handleCustomAddPlayer = useCallback(
    (player: Player) => {
      if (isLocalSolo) {
        const rec = localRecordRef.current;
        if (!rec) return;
        addLocalCustomPlayer(rec, player);
        setRoom({ ...rec.state });
        return;
      }
      void sendAction("customAddPlayer", { player });
    },
    [isLocalSolo, sendAction]
  );

  const handleCustomLockSquad = useCallback(
    (params: {
      teamId: TeamId;
      squadPlayerIds: string[];
      xiPlayerIds: string[];
      captainId: string;
      wicketkeeperId: string;
      impactSubIds: string[];
      seriesFormat: "single" | "bo3" | "bo5";
      pitchCondition: PitchCondition;
    }) => {
      if (isLocalSolo) {
        const rec = localRecordRef.current;
        if (!rec) return;
        const res = lockLocalCustomSquad(rec, params);
        if (!res.ok && res.error) showToast(res.error);
        else setRoom({ ...rec.state });
        return;
      }
      void sendAction("customLockSquad", params);
    },
    [isLocalSolo, sendAction, showToast]
  );

  const handleCustomUnlockSquad = useCallback(
    (teamId: TeamId) => {
      if (isLocalSolo) {
        const rec = localRecordRef.current;
        if (!rec) return;
        unlockLocalCustomSquad(rec, teamId);
        setRoom({ ...rec.state });
        return;
      }
      void sendAction("customUnlockSquad", { teamId });
    },
    [isLocalSolo, sendAction]
  );

  const handleCustomFillAIRival = useCallback(
    (rivalTeamId: TeamId) => {
      if (isLocalSolo) {
        const rec = localRecordRef.current;
        if (!rec) return;
        const res = fillLocalAIRival(rec, rivalTeamId);
        if (!res.ok && res.error) showToast(res.error);
        else setRoom({ ...rec.state });
        return;
      }
      void sendAction("customFillAIRival", { rivalTeamId });
    },
    [isLocalSolo, sendAction, showToast]
  );

  const handleConfirmName = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nameInput.trim();
    if (!clean) {
      setNameError("Please enter a manager name.");
      return;
    }
    setNameError(null);
    localStorage.setItem("ipl_manager_name", clean);
    setPlayerName(clean);
    setNeedsNamePrompt(false);
  };

  if (needsNamePrompt) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="glass-panel-gold w-full max-w-md rounded-2xl p-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-400/20 border border-amber-400/40 text-amber-300">
            <Users className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-extrabold text-white">
            {nameError ? "Choose a Unique Name" : "Join Auction Room"}
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Room Code: <span className="font-mono font-bold text-amber-300">{code}</span>
          </p>

          {nameError && (
            <div className="mt-4 flex items-start gap-2 rounded-xl bg-rose-500/15 border border-rose-400/40 px-3.5 py-2.5 text-left text-xs text-rose-200">
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{nameError}</span>
            </div>
          )}

          <form onSubmit={handleConfirmName} className="mt-5 space-y-4">
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              maxLength={24}
              autoFocus
              placeholder="Enter a unique manager name..."
              className="w-full rounded-xl bg-slate-950 border border-white/15 px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />
            <button
              type="submit"
              className="w-full rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-extrabold py-3 text-sm cursor-pointer"
            >
              Enter War Room
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="glass-panel max-w-md w-full rounded-2xl p-7 text-center">
          <Gavel className="h-10 w-10 text-rose-400 mx-auto mb-3" />
          <h1 className="text-xl font-extrabold text-white">Unable to Join Room</h1>
          <p className="text-sm text-slate-300 mt-2">{errorMsg}</p>
          <Link
            href="/"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold px-5 py-2.5 text-sm transition"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Auction Lobby
          </Link>
        </div>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 text-slate-300">
        <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
        <p className="text-sm font-medium">Entering Auction Room {code}...</p>
      </div>
    );
  }

  return (
    <>
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl bg-rose-600/95 border border-rose-400/50 px-4 py-2.5 text-xs font-bold text-white shadow-2xl">
          {toastMsg}
        </div>
      )}

      {room.phase === "lobby" && (
        <PreAuctionLobby
          room={room}
          mySocketId={clientId}
          myTeamId={myTeamId}
          playerName={playerName}
          onClaimTeam={(teamId) => sendAction("claimTeam", { teamId })}
          onStartAuction={() => sendAction("start")}
          onSendChat={handleSendChat}
          onSendReaction={handleSendReaction}
        />
      )}

      {room.phase === "custom_builder" && (
        <CustomSeriesBuilder
          room={room}
          mySocketId={clientId}
          myTeamId={myTeamId}
          onClaimTeam={(teamId) => sendAction("claimTeam", { teamId })}
          onAddCustomPlayer={handleCustomAddPlayer}
          onLockSquad={handleCustomLockSquad}
          onUnlockSquad={handleCustomUnlockSquad}
          onFillAIRival={handleCustomFillAIRival}
          onSendChat={handleSendChat}
          onSendReaction={handleSendReaction}
        />
      )}

      {(room.phase === "live" || room.phase === "paused") && (
        <AuctionWarRoom
          room={room}
          mySocketId={clientId}
          myTeamId={myTeamId}
          reactions={reactions}
          connectionStatus={connectionStatus}
          latencyMs={latencyMs}
          onBid={handleBid}
          onRespondRTM={handleRespondRTM}
          onSubmitRTMCounterRaise={handleSubmitCounterRaise}
          onSendChat={handleSendChat}
          onSendReaction={handleSendReaction}
          onTogglePause={handleTogglePause}
          onSkipPlayer={handleSkipPlayer}
          onReplaceWithAI={(teamId) => sendAction("replaceWithAI", { teamId })}
          onFastFinish={handleFastFinish}
          onUnlockPostAuction={() => sendAction("unlockPost")}
          onClaimAITeam={(teamId) => sendAction("claimTeam", { teamId })}
        />
      )}

      {room.phase === "completed" && (
        <PostAuctionHub
          room={room}
          mySocketId={clientId}
          myTeamId={myTeamId}
          reactions={reactions}
          onSaveXI={handleSaveXI}
          onDuelStart={handleDuelStart}
          onDuelLockXI={handleDuelLockXI}
          onDuelTossCall={handleDuelTossCall}
          onDuelNextGame={handleDuelNextGame}
          onDuelRematch={handleDuelRematch}
          onDuelReset={handleDuelReset}
          onSendChat={handleSendChat}
          onSendReaction={handleSendReaction}
        />
      )}
    </>
  );
}
