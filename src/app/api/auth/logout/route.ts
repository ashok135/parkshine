import { NextResponse } from "next/server";
import { clearSessionCookieOnResponse } from "@/server/auth/session";

export async function POST() {
  const response = NextResponse.json({
    data: {
      ok: true,
    },
  });
  clearSessionCookieOnResponse(response);
  return response;
}
