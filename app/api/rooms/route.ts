import { NextRequest, NextResponse } from "next/server";
import { listStoredRooms, isRedisConfigured } from "@/lib/room-store";
import { createServerlessRoom } from "@/lib/serverless-room-engine";
import { RoomSettings, TeamId } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const rooms = await listStoredRooms();
  return NextResponse.json({
    ok: true,
    storage: isRedisConfigured() ? "redis" : "memory",
    rooms,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      hostClientId: string;
      hostName: string;
      hostTeamId: TeamId;
      hostFriendCode?: string;
      settings?: Partial<RoomSettings>;
      soloMode?: boolean;
    };

    if (!body.hostClientId || !body.hostTeamId) {
      return NextResponse.json(
        { ok: false, error: "Missing hostClientId or hostTeamId." },
        { status: 400 }
      );
    }

    const record = await createServerlessRoom({
      hostClientId: body.hostClientId,
      hostName: body.hostName || "Captain",
      hostTeamId: body.hostTeamId,
      hostFriendCode: body.hostFriendCode,
      settings: body.settings,
      soloMode: Boolean(body.soloMode),
    });

    return NextResponse.json({
      ok: true,
      state: record.state,
      reactions: record.recentReactions,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to create room",
      },
      { status: 500 }
    );
  }
}
