import { NextRequest, NextResponse } from "next/server";
import { getLiveRoomState } from "@/lib/serverless-room-engine";
import { deleteStoredRoom } from "@/lib/room-store";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const clientId = req.nextUrl.searchParams.get("clientId") || undefined;
  const { record } = await getLiveRoomState(code, clientId);

  if (!record) {
    return NextResponse.json(
      {
        ok: false,
        error: `Room "${code.toUpperCase()}" not found. Create a new room or verify the 6-character code.`,
      },
      { status: 404 }
    );
  }

  return NextResponse.json({
    ok: true,
    state: record.state,
    reactions: record.recentReactions || [],
    serverNow: Date.now(),
  });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  await deleteStoredRoom(code);
  return NextResponse.json({ ok: true, deleted: code.toUpperCase() });
}
