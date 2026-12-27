"use client";

import React, { useEffect, useState, use } from "react";
import Link from "next/link";
import { ArrowLeft, Gavel, Loader2, Users } from "lucide-react";
import { PlayingXIConfig, ReactionEvent, RoomState, TeamId } from "@/lib/types";
import { getSocket } from "@/lib/socket-client";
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
  const [mySocketId, setMySocketId] = useState<string>("");
  const [playerName, setPlayerName] = useState<string>("");
  const [needsNamePrompt, setNeedsNamePrompt] = useState<boolean>(false);
  const [nameInput, setNameInput] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [reactions, setReactions] = useState<ReactionEvent[]>([]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3200);
  };

  useEffect(() => {
    const saved = localStorage.getItem("ipl_manager_name");
    if (saved && saved.trim()) {
      setPlayerName(saved.trim());
    } else {
      setNeedsNamePrompt(true);
    }
  }, []);

  useEffect(() => {
    if (!playerName || needsNamePrompt) return;

    const socket = getSocket();

    const doJoin = () => {
      setMySocketId(socket.id || "");
      socket.emit(
        "room:join",
        { code, playerName },
        (res: { ok: boolean; state?: RoomState; error?: string }) => {
          if (!res?.ok || !res.state) {
            setErrorMsg(res?.error || `Room ${code} does not exist.`);
            return;
          }
          setErrorMsg(null);
          setRoom(res.state);
        }
      );
    };

    const handleState = (nextState: RoomState) => {
      if (nextState.code === code) {
        setRoom(nextState);
      }
    };

    const handleReaction = (rx: ReactionEvent) => {
      setReactions((prev) => [...prev.slice(-6), rx]);
      setTimeout(() => {
        setReactions((prev) => prev.filter((item) => item.id !== rx.id));
      }, 3200);
    };

    socket.on("room:state", handleState);
    socket.on("room:reaction", handleReaction);
    socket.on("connect", doJoin);

    if (socket.connected) {
      doJoin();
    }

    return () => {
      socket.off("room:state", handleState);
      socket.off("room:reaction", handleReaction);
      socket.off("connect", doJoin);
    };
  }, [code, playerName, needsNamePrompt]);

  const myTeamId: TeamId | null = room
    ? (Object.values(room.teams).find(
        (t) => t.controllerType === "human" && t.socketId === mySocketId
      )?.teamId ?? null)
    : null;

  const handleConfirmName = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nameInput.trim() || "Guest Manager";
    localStorage.setItem("ipl_manager_name", clean);
    setPlayerName(clean);
    setNeedsNamePrompt(false);
  };

  const handleClaimTeam = (teamId: TeamId) => {
    const socket = getSocket();
    socket.emit(
      "room:claimTeam",
      { code, teamId, playerName },
      (res: { ok: boolean; error?: string }) => {
        if (!res?.ok && res?.error) showToast(res.error);
      }
    );
  };

  const handleStartAuction = () => {
    const socket = getSocket();
    socket.emit("auction:start", { code }, (res: { ok: boolean; error?: string }) => {
      if (!res?.ok && res?.error) showToast(res.error);
    });
  };

  const handleBid = (teamId: TeamId) => {
    const socket = getSocket();
    socket.emit(
      "auction:bid",
      { code, teamId },
      (res: { ok: boolean; error?: string }) => {
        if (!res?.ok && res?.error) showToast(res.error);
      }
    );
  };

  const handleRespondRTM = (accept: boolean) => {
    getSocket().emit(
      "auction:rtmRespond",
      { code, accept },
      (res: { ok: boolean; error?: string }) => {
        if (!res?.ok && res?.error) showToast(res.error);
      }
    );
  };

  const handleSubmitRTMCounterRaise = (amountLakhs: number | null) => {
    getSocket().emit(
      "auction:rtmCounterRaise",
      { code, amountLakhs },
      (res: { ok: boolean; error?: string }) => {
        if (!res?.ok && res?.error) showToast(res.error);
      }
    );
  };

  const handleSendChat = (text: string) => {
    getSocket().emit("room:chat", { code, senderName: playerName, text });
  };

  const handleSendReaction = (emoji: string) => {
    getSocket().emit("room:reaction", {
      code,
      emoji,
      senderName: playerName,
      teamId: myTeamId,
    });
  };

  const handleTogglePause = () => {
    getSocket().emit("auction:togglePause", { code });
  };

  const handleSkipPlayer = () => {
    getSocket().emit("auction:skip", { code });
  };

  const handleReplaceWithAI = (teamId: TeamId) => {
    getSocket().emit("auction:replaceWithAI", { code, teamId });
  };

  const handleFastFinish = () => {
    getSocket().emit("auction:fastFinish", { code });
  };

  const handleUnlockPostAuction = () => {
    getSocket().emit("auction:unlockPost", { code });
  };

  const handleSaveXI = (config: PlayingXIConfig) => {
    getSocket().emit(
      "post:saveXI",
      { code, config },
      (res: { ok: boolean; error?: string }) => {
        if (!res?.ok && res?.error) showToast(res.error);
      }
    );
  };

  // Friend clicked invite link for first time -> quick manager name prompt
  if (needsNamePrompt) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="glass-panel-gold w-full max-w-md rounded-2xl p-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-400/20 border border-amber-400/40 text-amber-300">
            <Users className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-extrabold text-white">Join Auction Room</h1>
          <p className="text-xs text-slate-400 mt-1">
            Room Code: <span className="font-mono font-bold text-amber-300">{code}</span>
          </p>
          <form onSubmit={handleConfirmName} className="mt-5 space-y-4">
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              maxLength={24}
              autoFocus
              placeholder="Enter your manager name..."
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

  // Room not found error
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

  // Loading state
  if (!room) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 text-slate-300">
        <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
        <p className="text-sm font-medium">Connecting to Auction Room {code}...</p>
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
          mySocketId={mySocketId}
          myTeamId={myTeamId}
          playerName={playerName}
          onClaimTeam={handleClaimTeam}
          onStartAuction={handleStartAuction}
          onSendChat={handleSendChat}
          onSendReaction={handleSendReaction}
        />
      )}

      {(room.phase === "live" || room.phase === "paused") && (
        <AuctionWarRoom
          room={room}
          mySocketId={mySocketId}
          myTeamId={myTeamId}
          reactions={reactions}
          onBid={handleBid}
          onRespondRTM={handleRespondRTM}
          onSubmitRTMCounterRaise={handleSubmitRTMCounterRaise}
          onSendChat={handleSendChat}
          onSendReaction={handleSendReaction}
          onTogglePause={handleTogglePause}
          onSkipPlayer={handleSkipPlayer}
          onReplaceWithAI={handleReplaceWithAI}
          onFastFinish={handleFastFinish}
          onUnlockPostAuction={handleUnlockPostAuction}
          onClaimAITeam={handleClaimTeam}
        />
      )}

      {room.phase === "completed" && (
        <PostAuctionHub
          room={room}
          mySocketId={mySocketId}
          myTeamId={myTeamId}
          onSaveXI={handleSaveXI}
        />
      )}
    </>
  );
}
