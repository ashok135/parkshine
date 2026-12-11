import { NextResponse } from "next/server";
import {
  CUSTOMER_SESSION_COOKIE,
  CUSTOMER_SESSION_COOKIE_OPTIONS,
} from "@/server/auth/customer-otp";

export async function POST() {
  const response = NextResponse.json({ data: { loggedOut: true } });
  response.cookies.set(CUSTOMER_SESSION_COOKIE, "", {
    ...CUSTOMER_SESSION_COOKIE_OPTIONS,
    maxAge: 0,
  });
  return response;
}
