import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  CUSTOMER_SESSION_COOKIE,
  CUSTOMER_SESSION_COOKIE_OPTIONS,
  signCustomerSessionToken,
  verifyOtpChallenge,
} from "@/server/auth/customer-otp";
import {
  DATABASE_UNAVAILABLE_CODE,
  DATABASE_UNAVAILABLE_MESSAGE,
  isDatabaseUnavailableError,
} from "@/server/db/errors";
import { getVerifiedCustomerProfile } from "@/server/services/customer-profile";
import { createRateLimiter } from "@/server/utils/rate-limit";

const verifyIpLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 20,
});

function getClientIp(request: NextRequest): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) {
    return fwd.split(",")[0]?.trim() || "unknown";
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

const verifyOtpSchema = z.object({
  mobile: z.string().trim().min(10),
  otp: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit OTP."),
  challengeToken: z.string().trim().min(10),
});

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const rl = verifyIpLimiter.check(`otp:verify:ip:${ip}`);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: {
            code: "RATE_LIMITED",
            message: "Too many verification attempts. Please wait.",
          },
        },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = verifyOtpSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message:
              parsed.error.issues[0]?.message ?? "Invalid OTP submission.",
          },
        },
        { status: 400 }
      );
    }

    const verification = verifyOtpChallenge({
      mobileInput: parsed.data.mobile,
      otpInput: parsed.data.otp,
      challengeToken: parsed.data.challengeToken,
    });

    if (!verification.valid) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_OTP",
            message: verification.reason ?? "Invalid or expired OTP.",
          },
        },
        { status: 400 }
      );
    }

    const profile = await getVerifiedCustomerProfile(verification.mobile10);
    const sessionToken = await signCustomerSessionToken(verification.mobile10);

    const response = NextResponse.json({
      data: profile,
    });
    response.cookies.set(
      CUSTOMER_SESSION_COOKIE,
      sessionToken,
      CUSTOMER_SESSION_COOKIE_OPTIONS
    );
    return response;
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      return NextResponse.json(
        {
          error: {
            code: DATABASE_UNAVAILABLE_CODE,
            message: DATABASE_UNAVAILABLE_MESSAGE,
          },
        },
        { status: 503 }
      );
    }
    console.error("[POST /api/customer/otp/verify] Error:", error);
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Unable to verify OTP right now.",
        },
      },
      { status: 500 }
    );
  }
}
