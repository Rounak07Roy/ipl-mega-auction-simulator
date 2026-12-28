"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  KeyRound,
  Loader2,
  Swords,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  FriendChallenge,
  FriendProfile,
  FriendSummary,
  TeamId,
} from "@/lib/types";
import { IPL_TEAMS_LIST } from "@/lib/teams";
import { getClientId } from "@/lib/client-id";
import { TeamBadge } from "./TeamBadge";

interface FriendsPanelProps {
  playerName: string;
  selectedTeam: TeamId;
  onChallengeCreated: (params: {
    friend: FriendSummary;
    auctionMode: "full10" | "duel2" | "custom_series";
    seriesFormat: "single" | "bo3" | "bo5";
    hostTeamId: TeamId;
    myFriendCode: string;
  }) => Promise<void>;
  onAcceptChallenge: (challenge: FriendChallenge, myFriendCode: string) => void;
  onProfileLoaded?: (friendCode: string) => void;
}

export function FriendsPanel({
  playerName,
  selectedTeam,
  onChallengeCreated,
  onAcceptChallenge,
  onProfileLoaded,
}: FriendsPanelProps) {
  const [profile, setProfile] = useState<FriendProfile | null>(null);
  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [addInput, setAddInput] = useState("");
  const [restoreInput, setRestoreInput] = useState("");
  const [showRestore, setShowRestore] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Challenge Modal state
  const [challengeTarget, setChallengeTarget] = useState<FriendSummary | null>(null);
  const [challengeAuctionMode, setChallengeAuctionMode] = useState<
    "full10" | "duel2" | "custom_series"
  >("custom_series");
  const [challengeSeries, setChallengeSeries] = useState<"single" | "bo3" | "bo5">("bo3");
  const [challengeTeam, setChallengeTeam] = useState<TeamId>(selectedTeam);
  const [sendingChallenge, setSendingChallenge] = useState(false);

  const showNotice = (type: "ok" | "err", text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 4000);
  };

  const fetchFriends = useCallback(async () => {
    const cid = getClientId();
    if (!cid) return;
    try {
      const res = await fetch(
        `/api/friends?clientId=${encodeURIComponent(cid)}&name=${encodeURIComponent(
          playerName || "Captain"
        )}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (data.ok && data.profile) {
        setProfile(data.profile);
        setFriends(data.friends || []);
        try {
          localStorage.setItem("ipl_friend_code", data.profile.friendCode);
        } catch {}
        onProfileLoaded?.(data.profile.friendCode);
      }
    } catch {}
  }, [playerName, onProfileLoaded]);

  useEffect(() => {
    void fetchFriends();
    const id = setInterval(() => {
      void fetchFriends();
    }, 10000);
    return () => clearInterval(id);
  }, [fetchFriends]);

  const postFriendAction = async (payload: Record<string, unknown>) => {
    const cid = getClientId();
    setBusy(true);
    try {
      const res = await fetch("/api/friends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId: cid,
          name: playerName || "Captain",
          ...payload,
        }),
      });
      const data = await res.json();
      if (data.profile) {
        setProfile(data.profile);
        setFriends(data.friends || []);
        try {
          localStorage.setItem("ipl_friend_code", data.profile.friendCode);
        } catch {}
        onProfileLoaded?.(data.profile.friendCode);
      }
      if (!data.ok && data.error) {
        showNotice("err", data.error);
      } else if (data.message) {
        showNotice("ok", data.message);
      }
      return data;
    } catch {
      showNotice("err", "Network error. Please try again.");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleCopyMyCode = async () => {
    if (!profile) return;
    try {
      await navigator.clipboard.writeText(profile.friendCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {}
  };

  const handleAddFriend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addInput.trim()) return;
    const res = await postFriendAction({
      action: "sendRequest",
      targetCode: addInput.trim(),
    });
    if (res?.ok) setAddInput("");
  };

  const handleRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreInput.trim()) return;
    const res = await postFriendAction({
      action: "restore",
      friendCode: restoreInput.trim(),
    });
    if (res?.ok) {
      setRestoreInput("");
      setShowRestore(false);
    }
  };

  const handleConfirmChallenge = async () => {
    if (!challengeTarget || !profile) return;
    setSendingChallenge(true);
    try {
      await onChallengeCreated({
        friend: challengeTarget,
        auctionMode: challengeAuctionMode,
        seriesFormat: challengeSeries,
        hostTeamId: challengeTeam,
        myFriendCode: profile.friendCode,
      });
      setChallengeTarget(null);
    } finally {
      setSendingChallenge(false);
    }
  };

  const handleDeclineChallenge = async () => {
    await postFriendAction({ action: "clearChallenge" });
  };

  return (
    <>
      {/* Incoming Live 1v1 Challenge Popup Banner */}
      {profile?.activeChallenge && (
        <div className="mb-6 rounded-2xl bg-gradient-to-r from-emerald-500/20 via-amber-500/15 to-blue-600/20 border border-emerald-400/60 p-4 shadow-[0_0_30px_rgba(16,185,129,0.2)] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-400 text-slate-950 shrink-0 animate-bounce">
              <Swords className="h-6 w-6" />
            </div>
            <div>
              <div className="text-[11px] font-extrabold uppercase tracking-widest text-emerald-300">
                ⚔️ Live 1v1 Challenge Received!
              </div>
              <div className="text-sm sm:text-base font-extrabold text-white">
                {profile.activeChallenge.fromName}{" "}
                <span className="font-mono text-xs text-amber-300">
                  ({profile.activeChallenge.fromCode})
                </span>{" "}
                challenged you!
              </div>
              <div className="text-[11px] text-slate-300 mt-0.5">
                {profile.activeChallenge.auctionMode === "custom_series"
                  ? "Custom XI & Retentions Series (No Auction)"
                  : profile.activeChallenge.auctionMode === "duel2"
                    ? "Fast 2-Team Elite Duel (55 Stars)"
                    : "Full 10-Team Auction → 1v1"}{" "}
                •{" "}
                {profile.activeChallenge.seriesFormat === "bo5"
                  ? "Best-of-5 Series"
                  : profile.activeChallenge.seriesFormat === "bo3"
                    ? "Best-of-3 Series"
                    : "Single Match"}{" "}
                • Room{" "}
                <span className="font-mono font-bold text-sky-300">
                  {profile.activeChallenge.roomCode}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={async () => {
                const ch = profile.activeChallenge!;
                await postFriendAction({ action: "clearChallenge" });
                onAcceptChallenge(ch, profile.friendCode);
              }}
              className="rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-extrabold px-4 py-2.5 text-xs sm:text-sm transition cursor-pointer shadow-lg"
            >
              Accept &amp; Join 1v1 →
            </button>
            <button
              onClick={handleDeclineChallenge}
              className="rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 font-bold px-3 py-2.5 text-xs transition cursor-pointer"
            >
              Decline
            </button>
          </div>
        </div>
      )}

      {/* Friends & Online 1v1 Card */}
      <section className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-extrabold text-white">
              Friends &amp; Online 1v1
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setShowRestore((v) => !v)}
            className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-400 hover:text-amber-300 transition cursor-pointer"
            title="Restore your Friend Code on a new phone or browser"
          >
            <KeyRound className="h-3 w-3" />
            {showRestore ? "Close" : "Restore ID"}
          </button>
        </div>

        {/* Your Friend Code Strip */}
        <div className="rounded-xl bg-slate-950/75 border border-amber-400/25 px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
              Your Friend Code
            </div>
            <div className="font-mono text-sm font-extrabold text-amber-300 tracking-wide">
              {profile ? profile.friendCode : "Generating..."}
            </div>
          </div>
          <button
            type="button"
            onClick={handleCopyMyCode}
            disabled={!profile}
            className="inline-flex items-center gap-1 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 px-2.5 py-1.5 text-[11px] font-bold text-amber-200 transition cursor-pointer"
          >
            {copiedCode ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" /> Copied
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" /> Copy
              </>
            )}
          </button>
        </div>

        {/* Optional Restore Friend Code on another device */}
        {showRestore && (
          <form onSubmit={handleRestore} className="flex gap-1.5">
            <input
              type="text"
              value={restoreInput}
              onChange={(e) => setRestoreInput(e.target.value.toUpperCase())}
              placeholder="Existing code e.g. ROUNAK#4821"
              className="flex-1 rounded-lg bg-slate-950 border border-white/15 px-3 py-1.5 text-xs font-mono text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none uppercase"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold px-3 py-1.5 text-xs cursor-pointer"
            >
              Restore
            </button>
          </form>
        )}

        {/* Add Friend Form */}
        <form onSubmit={handleAddFriend} className="flex gap-1.5">
          <input
            type="text"
            value={addInput}
            onChange={(e) => setAddInput(e.target.value.toUpperCase())}
            placeholder="Add friend code (e.g. RAHUL#4821)"
            className="flex-1 rounded-xl bg-slate-950/80 border border-white/15 px-3 py-2 text-xs font-mono text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none uppercase"
          />
          <button
            type="submit"
            disabled={busy || !addInput.trim()}
            className="inline-flex items-center gap-1 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-bold px-3 py-2 text-xs transition cursor-pointer"
          >
            <UserPlus className="h-3.5 w-3.5" /> Add
          </button>
        </form>

        {notice && (
          <div
            className={`rounded-lg px-3 py-2 text-[11px] font-semibold ${
              notice.type === "ok"
                ? "bg-emerald-500/15 border border-emerald-400/35 text-emerald-200"
                : "bg-rose-500/15 border border-rose-400/35 text-rose-200"
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Pending Incoming Friend Requests */}
        {profile && profile.incomingRequests.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-300">
              Friend Requests ({profile.incomingRequests.length})
            </div>
            {profile.incomingRequests.map((req) => (
              <div
                key={req.fromCode}
                className="rounded-xl bg-amber-500/10 border border-amber-400/35 px-3 py-2 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">
                    {req.fromName}
                  </div>
                  <div className="text-[10px] font-mono text-amber-200">
                    {req.fromCode}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      postFriendAction({
                        action: "respondRequest",
                        targetCode: req.fromCode,
                        accept: true,
                      })
                    }
                    className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold px-2.5 py-1 text-[10px] cursor-pointer"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      postFriendAction({
                        action: "respondRequest",
                        targetCode: req.fromCode,
                        accept: false,
                      })
                    }
                    className="rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 font-bold px-2 py-1 text-[10px] cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Friends List */}
        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
          {friends.length === 0 ? (
            <p className="text-[11px] text-slate-400 text-center py-3">
              Share your Friend Code above with friends to track your Head-to-Head W–L record and challenge them to online 1v1s!
            </p>
          ) : (
            friends.map((f) => (
              <div
                key={f.friendCode}
                className="rounded-xl bg-slate-950/65 border border-white/10 px-3 py-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        f.online ? "bg-emerald-400 animate-pulse" : "bg-slate-600"
                      }`}
                    />
                    <span className="text-xs font-bold text-white truncate">
                      {f.name}
                    </span>
                    <span className="rounded bg-white/8 px-1.5 py-0.2 font-mono text-[9px] text-amber-300 font-bold">
                      {f.wins}W–{f.losses}L
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                    {f.friendCode} • {f.online ? "Online" : "Offline"}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setChallengeTeam(selectedTeam);
                      setChallengeTarget(f);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/45 px-2.5 py-1.5 text-[10px] font-extrabold text-emerald-200 transition cursor-pointer"
                  >
                    <Swords className="h-3 w-3" /> 1v1
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      postFriendAction({
                        action: "removeFriend",
                        targetCode: f.friendCode,
                      })
                    }
                    className="rounded-lg bg-white/5 hover:bg-rose-500/25 p-1.5 text-slate-400 hover:text-rose-300 transition cursor-pointer"
                    title="Remove friend"
                  >
                    <UserMinus className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Challenge Friend to Online 1v1 Modal */}
      {challengeTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="glass-panel-gold w-full max-w-lg rounded-2xl p-5 sm:p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <Swords className="h-5 w-5 text-emerald-400" />
                <h3 className="text-lg font-extrabold text-white">
                  Challenge {challengeTarget.name} to Online 1v1
                </h3>
              </div>
              <button
                onClick={() => setChallengeTarget(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4">
              {/* Auction / Series Draft Mode */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-2">
                  1. Choose Squad Mode
                </label>
                <div className="grid sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setChallengeAuctionMode("custom_series")}
                    className={`rounded-xl p-3 text-left border transition cursor-pointer ${
                      challengeAuctionMode === "custom_series"
                        ? "bg-sky-500/20 border-sky-400 text-white"
                        : "bg-slate-950/65 border-white/10 text-slate-300 hover:bg-white/5"
                    }`}
                  >
                    <div className="text-xs font-extrabold">Custom XI &amp; Retentions</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      Pick custom 11 + retentions directly → Series! First-locked keeps stars.
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setChallengeAuctionMode("full10")}
                    className={`rounded-xl p-3 text-left border transition cursor-pointer ${
                      challengeAuctionMode === "full10"
                        ? "bg-amber-400/18 border-amber-400 text-white"
                        : "bg-slate-950/65 border-white/10 text-slate-300 hover:bg-white/5"
                    }`}
                  >
                    <div className="text-xs font-extrabold">Full 10-Team Auction</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      231 players • You + Friend + 8 Smart AI → then 1v1!
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setChallengeAuctionMode("duel2")}
                    className={`rounded-xl p-3 text-left border transition cursor-pointer ${
                      challengeAuctionMode === "duel2"
                        ? "bg-emerald-500/18 border-emerald-400 text-white"
                        : "bg-slate-950/65 border-white/10 text-slate-300 hover:bg-white/5"
                    }`}
                  >
                    <div className="text-xs font-extrabold">2-Team Elite Auction</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      Top 55 IPL stars • Pure 1v1 auction (0 AI)
                    </div>
                  </button>
                </div>
              </div>

              {/* Match Series Format */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-2">
                  2. Series Length (Secret XI + Live Toss)
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setChallengeSeries("single")}
                    className={`rounded-xl py-2.5 px-2 text-xs font-extrabold border transition cursor-pointer ${
                      challengeSeries === "single"
                        ? "bg-sky-500/20 border-sky-400 text-sky-200"
                        : "bg-slate-950/65 border-white/10 text-slate-400"
                    }`}
                  >
                    1 Match
                  </button>
                  <button
                    type="button"
                    onClick={() => setChallengeSeries("bo3")}
                    className={`rounded-xl py-2.5 px-2 text-xs font-extrabold border transition cursor-pointer ${
                      challengeSeries === "bo3"
                        ? "bg-amber-400/20 border-amber-400 text-amber-200"
                        : "bg-slate-950/65 border-white/10 text-slate-400"
                    }`}
                  >
                    🏆 Best of 3
                  </button>
                  <button
                    type="button"
                    onClick={() => setChallengeSeries("bo5")}
                    className={`rounded-xl py-2.5 px-2 text-xs font-extrabold border transition cursor-pointer ${
                      challengeSeries === "bo5"
                        ? "bg-emerald-500/20 border-emerald-400 text-emerald-200"
                        : "bg-slate-950/65 border-white/10 text-slate-400"
                    }`}
                  >
                    🔥 Best of 5
                  </button>
                </div>
              </div>

              {/* Pick Your Franchise */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-2">
                  3. Pick Your IPL Franchise
                </label>
                <div className="grid grid-cols-5 gap-2">
                  {IPL_TEAMS_LIST.map((team) => {
                    const active = challengeTeam === team.id;
                    return (
                      <button
                        key={team.id}
                        type="button"
                        onClick={() => setChallengeTeam(team.id)}
                        className={`flex flex-col items-center gap-1 rounded-xl p-2 border transition cursor-pointer ${
                          active
                            ? "bg-amber-400/20 border-amber-400"
                            : "bg-slate-950/65 border-white/10 hover:bg-white/10"
                        }`}
                      >
                        <TeamBadge teamId={team.id} size={32} />
                        <span className="text-[10px] font-extrabold text-white">
                          {team.shortName}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={handleConfirmChallenge}
                disabled={sendingChallenge}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-slate-950 font-extrabold py-3.5 px-5 text-sm shadow-lg transition disabled:opacity-50 cursor-pointer"
              >
                {sendingChallenge ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Sending Challenge &amp; Opening Room...
                  </>
                ) : (
                  <>
                    <Swords className="h-4 w-4" /> Send Live Challenge to {challengeTarget.name}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
