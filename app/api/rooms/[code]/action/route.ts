import { NextRequest, NextResponse } from "next/server";
import { executeRoomAction } from "@/lib/serverless-room-engine";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const body = (await req.json()) as {
      action: string;
      [key: string]: unknown;
    };

    if (!body.action) {
      return NextResponse.json(
        { ok: false, error: "Missing action." },
        { status: 400 }
      );
    }

    const result = await executeRoomAction(code, body.action, body);
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Action failed",
      },
      { status: 500 }
    );
  }
}
