"use client";

import React, { useCallback, useEffect, useRef, useState, use } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, Gavel, Loader2, Users } from "lucide-react";
import { PlayingXIConfig, ReactionEvent, RoomState, TeamId } from "@/lib/types";
import { getClientId } from "@/lib/client-id";
import { getNextBidAmount } from "@/lib/auction-utils";
import { PreAuctionLobby } from "@/components/PreAuctionLobby";
import { AuctionWarRoom } from "@/components/AuctionWarRoom";
import { PostAuctionHub } from "@/components/PostAuctionHub";

export default function RoomPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code: rawCode } = use(params);
  const code = rawCode.toUpperCase();

  const [room, setRoom] = useState<RoomState | null>(null);
  const [clientId, setClientId] = useState<string>("");
  const [playerName, setPlayerName] = useState<string>("");
  const [needsNamePrompt, setNeedsNamePrompt] = useState<boolean>(false);
  const [nameInput, setNameInput] = useState<string>("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [reactions, setReactions] = useState<ReactionEvent[]>([]);

  const inFlightRef = useRef<boolean>(false);
  const hasRoomRef = useRef<boolean>(false);
  const actionSeqRef = useRef<number>(0);
  const bidLockRef = useRef<boolean>(false);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3200);
  }, []);

  // Hydrate prefetched room instantly (0ms handoff from Create/Solo!)
  useEffect(() => {
    setClientId(getClientId());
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

  const pollNow = useCallback(async () => {
    if (inFlightRef.current || bidLockRef.current) return;
    inFlightRef.current = true;
    const seqAtStart = actionSeqRef.current;
    try {
      const res = await fetch(`/api/rooms/${code}`, { cache: "no-store" });
      const data = (await res.json()) as {
        ok: boolean;
        state?: RoomState;
        reactions?: ReactionEvent[];
        error?: string;
      };
      if (actionSeqRef.current !== seqAtStart) return;

      if (data.ok && data.state) {
        hasRoomRef.current = true;
        setRoom(data.state);
        if (Array.isArray(data.reactions)) {
          setReactions(data.reactions);
        }
      } else if (res.status === 404 && !hasRoomRef.current) {
        setErrorMsg(data.error || `Room ${code} not found.`);
      }
    } catch {
      // Ignore transient poll errors
    } finally {
      inFlightRef.current = false;
    }
  }, [code]);

  const sendAction = useCallback(
    async (action: string, extra: Record<string, unknown> = {}) => {
      if (!clientId) return;
      actionSeqRef.current += 1;
      try {
        const res = await fetch(`/api/rooms/${code}/action`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            clientId,
            playerName,
            ...extra,
          }),
        });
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
          hasRoomRef.current = true;
          setRoom(data.state);
          setErrorMsg(null);
          setNameError(null);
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
        if (action === "join" && !hasRoomRef.current) {
          setErrorMsg("Unable to connect to auction room.");
        } else {
          showToast("Network glitch — syncing...");
        }
      }
    },
    [code, clientId, playerName, showToast]
  );

  // Optimistic bid handler for instant 0ms response!
  const handleBid = useCallback(
    async (teamId: TeamId) => {
      if (!clientId || bidLockRef.current) return;
      bidLockRef.current = true;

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
        bidLockRef.current = false;
      }
    },
    [clientId, sendAction]
  );

  // Initial join once name & clientId are ready
  useEffect(() => {
    if (!clientId || !playerName || needsNamePrompt) return;
    void sendAction("join");
  }, [clientId, playerName, needsNamePrompt, sendAction]);

  const roomPhase = room?.phase;
  const hasGavel = Boolean(room?.lastGavel);
  const rtmStage = room?.rtmState?.stage ?? null;

  // Stable live serverless polling (never depends on `room` object!)
  useEffect(() => {
    if (!clientId || !playerName || needsNamePrompt || errorMsg) return;

    const intervalMs =
      roomPhase === "live"
        ? 450
        : roomPhase === "completed"
          ? 3000
          : 1200;

    const id = setInterval(() => {
      void pollNow();
    }, intervalMs);

    return () => clearInterval(id);
  }, [code, clientId, playerName, needsNamePrompt, errorMsg, roomPhase, pollNow]);

  // Smooth 100ms local countdown interpolation between server polls
  useEffect(() => {
    if (roomPhase !== "live" || hasGavel) return;
    const tick = setInterval(() => {
      setRoom((prev) => {
        if (!prev || prev.phase !== "live" || prev.lastGavel) return prev;
        if (prev.rtmState) {
          const nextMs = Math.max(0, prev.rtmState.timerRemainingMs - 100);
          return {
            ...prev,
            rtmState: {
              ...prev.rtmState,
              timerRemainingMs: nextMs,
            },
          };
        }
        const nextMs = Math.max(0, prev.timerRemainingMs - 100);
        return {
          ...prev,
          timerRemainingMs: nextMs,
        };
      });
    }, 100);
    return () => clearInterval(tick);
  }, [roomPhase, hasGavel, rtmStage]);

  const myTeamId: TeamId | null = room
    ? (Object.values(room.teams).find(
        (t) => t.controllerType === "human" && t.socketId === clientId
      )?.teamId ?? null)
    : null;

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
          onSendChat={(text) => sendAction("chat", { text })}
          onSendReaction={(emoji) =>
            sendAction("reaction", { emoji, teamId: myTeamId })
          }
        />
      )}

      {(room.phase === "live" || room.phase === "paused") && (
        <AuctionWarRoom
          room={room}
          mySocketId={clientId}
          myTeamId={myTeamId}
          reactions={reactions}
          onBid={handleBid}
          onRespondRTM={(accept) => sendAction("rtmRespond", { accept })}
          onSubmitRTMCounterRaise={(amountLakhs) =>
            sendAction("rtmCounterRaise", { amountLakhs })
          }
          onSendChat={(text) => sendAction("chat", { text })}
          onSendReaction={(emoji) =>
            sendAction("reaction", { emoji, teamId: myTeamId })
          }
          onTogglePause={() => sendAction("togglePause")}
          onSkipPlayer={() => sendAction("skip")}
          onReplaceWithAI={(teamId) => sendAction("replaceWithAI", { teamId })}
          onFastFinish={() => sendAction("fastFinish")}
          onUnlockPostAuction={() => sendAction("unlockPost")}
          onClaimAITeam={(teamId) => sendAction("claimTeam", { teamId })}
        />
      )}

      {room.phase === "completed" && (
        <PostAuctionHub
          room={room}
          mySocketId={clientId}
          myTeamId={myTeamId}
          onSaveXI={(config: PlayingXIConfig) => sendAction("saveXI", { config })}
        />
      )}
    </>
  );
}
