import { NextResponse } from "next/server";
import { roomManager } from "@/lib/room-manager";

export async function GET() {
  return NextResponse.json({
    ok: true,
    rooms: roomManager.listActiveRooms(),
  });
}
