import { beforeAll, describe, expect, it } from "vitest";
import {
  createOtpChallenge,
  isValidIndianMobile10,
  normalizeIndianMobile10,
  signCustomerSessionToken,
  verifyCustomerSessionToken,
  verifyOtpChallenge,
} from "@/server/auth/customer-otp";

beforeAll(() => {
  process.env.AUTH_SECRET = "test-secret-for-customer-otp-verification-1234";
});

describe("Customer Phone OTP & Session", () => {
  it("normalizes Indian mobile inputs consistently", () => {
    expect(normalizeIndianMobile10("+91 98765 43210")).toBe("9876543210");
    expect(normalizeIndianMobile10("09876543210")).toBe("9876543210");
    expect(normalizeIndianMobile10("919876543210")).toBe("9876543210");
    expect(isValidIndianMobile10("9876543210")).toBe(true);
    expect(isValidIndianMobile10("1234567890")).toBe(false);
  });

  it("creates and verifies a valid 6-digit OTP challenge", () => {
    const challenge = createOtpChallenge("+91 9876543210");
    expect(challenge.mobile10).toBe("9876543210");
    expect(challenge.otp).toMatch(/^\d{6}$/);

    const ok = verifyOtpChallenge({
      mobileInput: "9876543210",
      otpInput: challenge.otp,
      challengeToken: challenge.challengeToken,
    });
    expect(ok.valid).toBe(true);
    expect(ok.mobile10).toBe("9876543210");
  });

  it("rejects wrong OTP or mismatched mobile number", () => {
    const challenge = createOtpChallenge("9876543210");

    const wrongOtp = verifyOtpChallenge({
      mobileInput: "9876543210",
      otpInput: challenge.otp === "000000" ? "111111" : "000000",
      challengeToken: challenge.challengeToken,
    });
    expect(wrongOtp.valid).toBe(false);

    const wrongMobile = verifyOtpChallenge({
      mobileInput: "9876543211",
      otpInput: challenge.otp,
      challengeToken: challenge.challengeToken,
    });
    expect(wrongMobile.valid).toBe(false);
  });

  it("signs and verifies a customer session JWT", async () => {
    const jwt = await signCustomerSessionToken("9876543210");
    const parsed = await verifyCustomerSessionToken(jwt);
    expect(parsed).toEqual({ mobile10: "9876543210" });

    const invalid = await verifyCustomerSessionToken("bad.jwt.token");
    expect(invalid).toBeNull();
  });
});
