import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  createOtpChallenge,
  isValidIndianMobile10,
  isWhatsAppConfigured,
  normalizeIndianMobile10,
} from "@/server/auth/customer-otp";
import { createRateLimiter } from "@/server/utils/rate-limit";

const sendIpLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 15,
});
const sendMobileLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 5,
});

function getClientIp(request: NextRequest): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) {
    return fwd.split(",")[0]?.trim() || "unknown";
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

const sendOtpSchema = z.object({
  mobile: z.string().trim().min(10, "Enter a valid 10-digit mobile number."),
});

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const ipRl = sendIpLimiter.check(`otp:send:ip:${ip}`);
    if (!ipRl.allowed) {
      return NextResponse.json(
        {
          error: {
            code: "RATE_LIMITED",
            message: "Too many OTP requests. Please wait a few minutes.",
          },
        },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = sendOtpSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message:
              parsed.error.issues[0]?.message ?? "Invalid mobile number.",
          },
        },
        { status: 400 }
      );
    }

    const mobile10 = normalizeIndianMobile10(parsed.data.mobile);
    if (!isValidIndianMobile10(mobile10)) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Enter a valid 10-digit Indian mobile number.",
          },
        },
        { status: 400 }
      );
    }

    const mobileRl = sendMobileLimiter.check(`otp:send:mobile:${mobile10}`);
    if (!mobileRl.allowed) {
      return NextResponse.json(
        {
          error: {
            code: "RATE_LIMITED",
            message: "Too many OTP attempts for this number. Try again shortly.",
          },
        },
        { status: 429 }
      );
    }

    const challenge = createOtpChallenge(mobile10);
    const whatsappLive = isWhatsAppConfigured();

    if (whatsappLive) {
      try {
        const res = await fetch(
          `https://graph.facebook.com/v20.0/${process.env.WHATSAPP_PHONE_ID}/messages`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              messaging_product: "whatsapp",
              to: `91${mobile10}`,
              type: "text",
              text: {
                body: `Your ParkShine verification OTP is ${challenge.otp}. Valid for 10 minutes.`,
              },
            }),
          }
        );
        if (!res.ok) {
          console.error(
            "[ParkShine:OTP] WhatsApp dispatch failed:",
            res.status,
            await res.text().catch(() => "")
          );
        }
      } catch (err) {
        console.error("[ParkShine:OTP] WhatsApp dispatch error:", err);
      }
    } else {
      console.info(
        `[ParkShine:OTP:DevFallback] Mobile=+91${mobile10} OTP=${challenge.otp}`
      );
    }

    return NextResponse.json({
      data: {
        mobile: mobile10,
        challengeToken: challenge.challengeToken,
        expiresAt: challenge.expiresAt,
        deliveryMode: whatsappLive ? "whatsapp" : "dev_fallback",
        // Returned only when WhatsApp/SMS credentials are not configured so MVP testing works seamlessly.
        ...(whatsappLive ? {} : { devOtp: challenge.otp }),
      },
    });
  } catch (error) {
    console.error("[POST /api/customer/otp/send] Error:", error);
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Unable to send OTP right now.",
        },
      },
      { status: 500 }
    );
  }
}
