import { NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { getCustomerSession } from "@/server/auth/customer-otp";
import {
  DATABASE_UNAVAILABLE_CODE,
  DATABASE_UNAVAILABLE_MESSAGE,
  isDatabaseUnavailableError,
} from "@/server/db/errors";
import { getVerifiedCustomerProfile } from "@/server/services/customer-profile";

export async function GET() {
  try {
    const session = await getCustomerSession();
    if (!session) {
      return NextResponse.json({ data: { verified: false } });
    }

    const profile = await getVerifiedCustomerProfile(session.mobile10);
    return NextResponse.json({
      data: {
        verified: true,
        ...profile,
      },
    });
  } catch (error) {
    unstable_rethrow(error);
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
    console.error("[GET /api/customer/me] Error:", error);
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Unable to load customer profile.",
        },
      },
      { status: 500 }
    );
  }
}
