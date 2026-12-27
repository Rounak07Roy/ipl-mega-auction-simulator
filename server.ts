import { createServer } from "http";
import next from "next";
import { Server as SocketIOServer } from "socket.io";
import { roomManager } from "./lib/room-manager";
import { PlayingXIConfig, RoomSettings, TeamId } from "./lib/types";

const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.HOSTNAME || "0.0.0.0";
const port = parseInt(process.env.PORT || "3000", 10);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const httpServer = createServer((req, res) => {
    handle(req, res);
  });

  const io = new SocketIOServer(httpServer, {
    path: "/api/socket",
    cors: {
      origin: "*",
      methods: ["GET", "POST"],
    },
  });

  roomManager.setBroadcaster((roomCode, state) => {
    io.to(`room:${roomCode}`).emit("room:state", state);
  });

  io.on("connection", (socket) => {
    socket.on(
      "room:create",
      (
        payload: {
          hostName: string;
          hostTeamId: TeamId;
          settings?: Partial<RoomSettings>;
        },
        cb?: (res: { ok: boolean; state?: unknown; error?: string }) => void
      ) => {
        try {
          const state = roomManager.createRoom(
            socket.id,
            payload.hostName,
            payload.hostTeamId,
            payload.settings
          );
          socket.join(`room:${state.code}`);
          cb?.({ ok: true, state });
        } catch (err) {
          cb?.({ ok: false, error: err instanceof Error ? err.message : "Failed to create room" });
        }
      }
    );

    socket.on(
      "room:createSolo",
      (
        payload: {
          hostName: string;
          hostTeamId: TeamId;
          settings?: Partial<RoomSettings>;
        },
        cb?: (res: { ok: boolean; state?: unknown; error?: string }) => void
      ) => {
        try {
          const state = roomManager.createSoloDemoRoom(
            socket.id,
            payload.hostName,
            payload.hostTeamId,
            payload.settings
          );
          socket.join(`room:${state.code}`);
          cb?.({ ok: true, state });
        } catch (err) {
          cb?.({ ok: false, error: err instanceof Error ? err.message : "Failed to launch solo room" });
        }
      }
    );

    socket.on(
      "room:join",
      (
        payload: { code: string; playerName: string; preferredTeamId?: TeamId },
        cb?: (res: {
          ok: boolean;
          state?: unknown;
          assignedTeamId?: TeamId | null;
          error?: string;
        }) => void
      ) => {
        const res = roomManager.joinRoom(
          payload.code,
          socket.id,
          payload.playerName,
          payload.preferredTeamId
        );
        if (res.error || !res.state) {
          cb?.({ ok: false, error: res.error || "Room not found" });
          return;
        }
        socket.join(`room:${res.state.code}`);
        cb?.({ ok: true, state: res.state, assignedTeamId: res.assignedTeamId ?? null });
      }
    );

    socket.on(
      "room:claimTeam",
      (
        payload: { code: string; teamId: TeamId; playerName: string },
        cb?: (res: { ok: boolean; state?: unknown; error?: string }) => void
      ) => {
        const res = roomManager.claimTeam(
          payload.code,
          socket.id,
          payload.teamId,
          payload.playerName
        );
        if (res.error) {
          cb?.({ ok: false, error: res.error });
          return;
        }
        cb?.({ ok: true, state: res.state });
      }
    );

    socket.on(
      "auction:start",
      (
        payload: { code: string },
        cb?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const res = roomManager.startAuction(payload.code, socket.id);
        cb?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on(
      "auction:bid",
      (
        payload: { code: string; teamId: TeamId },
        cb?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const res = roomManager.placeBid(payload.code, payload.teamId, socket.id);
        cb?.(res);
      }
    );

    socket.on(
      "auction:rtmRespond",
      (
        payload: { code: string; accept: boolean },
        cb?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const res = roomManager.respondRTM(payload.code, socket.id, payload.accept);
        cb?.(res);
      }
    );

    socket.on(
      "auction:rtmCounterRaise",
      (
        payload: { code: string; amountLakhs: number | null },
        cb?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const res = roomManager.submitRTMCounterRaise(
          payload.code,
          socket.id,
          payload.amountLakhs
        );
        cb?.(res);
      }
    );

    socket.on(
      "room:chat",
      (
        payload: { code: string; senderName: string; text: string },
        cb?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const res = roomManager.addChatMessage(
          payload.code,
          socket.id,
          payload.senderName,
          payload.text
        );
        cb?.({ ok: res.ok, error: res.error });
      }
    );

    socket.on(
      "room:reaction",
      (payload: { code: string; emoji: string; senderName: string; teamId: TeamId | null }) => {
        const code = payload.code.trim().toUpperCase();
        io.to(`room:${code}`).emit("room:reaction", {
          id: `rx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          emoji: String(payload.emoji || "🔥").slice(0, 4),
          senderName: String(payload.senderName || "Manager").slice(0, 24),
          teamId: payload.teamId,
          timestamp: Date.now(),
        });
      }
    );

    socket.on(
      "auction:togglePause",
      (
        payload: { code: string },
        cb?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const res = roomManager.togglePause(payload.code, socket.id);
        cb?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on(
      "auction:skip",
      (
        payload: { code: string },
        cb?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const res = roomManager.skipCurrentPlayer(payload.code, socket.id);
        cb?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on(
      "auction:replaceWithAI",
      (
        payload: { code: string; teamId: TeamId },
        cb?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const res = roomManager.replaceWithAI(payload.code, socket.id, payload.teamId);
        cb?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on(
      "auction:fastFinish",
      (
        payload: { code: string },
        cb?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const res = roomManager.fastFinishAuction(payload.code, socket.id);
        cb?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on(
      "auction:unlockPost",
      (
        payload: { code: string },
        cb?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const res = roomManager.unlockPostAuction(payload.code, socket.id);
        cb?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on(
      "post:saveXI",
      (
        payload: { code: string; config: PlayingXIConfig },
        cb?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const res = roomManager.savePlayingXI(payload.code, socket.id, payload.config);
        cb?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on("disconnect", () => {
      roomManager.handleDisconnect(socket.id);
    });
  });

  httpServer.listen(port, () => {
    console.log(`\n🏏 IPL Mega Auction Simulator ready on http://localhost:${port}\n`);
  });
});
