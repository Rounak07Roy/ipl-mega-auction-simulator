"use client";

import React, { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { ChatMessage } from "@/lib/types";
import { TeamBadge } from "./TeamBadge";

const REACTION_EMOJIS = ["🔥", "💰", "😱", "🔨", "🏏", "👑"];

interface WarRoomChatProps {
  messages: ChatMessage[];
  onSendMessage: (text: string) => void;
  onSendReaction: (emoji: string) => void;
  compact?: boolean;
}

export function WarRoomChat({
  messages,
  onSendMessage,
  onSendReaction,
  compact = false,
}: WarRoomChatProps) {
  const [text, setText] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = text.trim();
    if (!cleaned) return;
    onSendMessage(cleaned);
    setText("");
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Quick Emoji Reactions Strip */}
      <div className="flex items-center justify-between gap-1 rounded-xl bg-slate-950/70 border border-white/8 px-2 py-1.5 mb-2.5">
        <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold pl-1">
          React:
        </span>
        <div className="flex items-center gap-1">
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onSendReaction(emoji)}
              className="rounded-lg bg-white/5 hover:bg-white/15 active:scale-125 px-1.5 py-0.5 text-sm transition cursor-pointer"
              title={`Send ${emoji} reaction`}
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>

      {/* Messages List */}
      <div
        className={`flex-1 overflow-y-auto space-y-2 pr-1 ${
          compact ? "max-h-52" : ""
        }`}
      >
        {messages.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            No messages yet — drop a comment or react to the bidding war!
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className="rounded-xl bg-slate-950/65 border border-white/8 px-3 py-2 text-xs"
            >
              <div className="flex items-center justify-between gap-2 mb-0.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  {m.teamId && <TeamBadge teamId={m.teamId} size={16} />}
                  <span className="font-bold text-amber-200 truncate">
                    {m.senderName}
                  </span>
                  {m.teamId && (
                    <span className="text-[10px] font-mono text-slate-400">
                      ({m.teamId})
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-mono text-slate-500 shrink-0">
                  {new Date(m.timestamp).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
              <p className="text-slate-200 break-words leading-snug">{m.text}</p>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      {/* Input Bar */}
      <form onSubmit={handleSubmit} className="mt-2.5 flex items-center gap-1.5">
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={240}
          placeholder="Chat in the war room..."
          className="flex-1 rounded-xl bg-slate-950/90 border border-white/15 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
        />
        <button
          type="submit"
          className="inline-flex items-center justify-center rounded-xl bg-blue-600 hover:bg-blue-500 p-2 text-white transition cursor-pointer"
          aria-label="Send message"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
}
