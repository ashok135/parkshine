import { describe, expect, it } from "vitest";
import {
  formatInrFromPaise,
  formatIstDate,
  formatIstDateKey,
  formatIstDateTime,
  formatIstTime,
} from "@/server/utils/format";
import { checkRateLimit, createRateLimiter } from "@/server/utils/rate-limit";

describe("format utilities (IST & INR)", () => {
  it("formats integer paise to INR ₹ cleanly", () => {
    expect(formatInrFromPaise(29900)).toBe("₹299");
    expect(formatInrFromPaise(49900)).toBe("₹499");
    expect(formatInrFromPaise(99900)).toBe("₹999");
    expect(formatInrFromPaise(100000)).toBe("₹1,000");
    expect(formatInrFromPaise(49950)).toBe("₹499.50");
    expect(formatInrFromPaise(29900, { showDecimals: true })).toBe("₹299.00");
  });

  it("throws on non-finite paise", () => {
    expect(() => formatInrFromPaise(Number.NaN)).toThrow();
    expect(() => formatInrFromPaise(Number.POSITIVE_INFINITY)).toThrow();
  });

  it("formats UTC timestamps in Asia/Kolkata timezone", () => {
    // 2026-12-10T04:00:00Z = 09:30 AM IST on 2026-12-10
    const utcDate = new Date("2026-12-10T04:00:00.000Z");
    expect(formatIstDateKey(utcDate)).toBe("2026-12-10");
    expect(formatIstDate(utcDate)).toContain("10");
    expect(formatIstDate(utcDate)).toContain("Dec");
    expect(formatIstDate(utcDate)).toContain("2026");
    expect(formatIstTime(utcDate).toLowerCase()).toContain("09:30");
    expect(formatIstTime(utcDate).toLowerCase()).toContain("am");
    expect(formatIstDateTime(utcDate)).toContain("2026");

    // Crosses midnight into next IST day: 2026-12-10T19:00:00Z = 2026-12-11 00:30 AM IST
    const nextIstDay = new Date("2026-12-10T19:00:00.000Z");
    expect(formatIstDateKey(nextIstDay)).toBe("2026-12-11");
  });
});

describe("sliding-window rate limiter", () => {
  it("allows up to maxRequests within windowMs and blocks excess", () => {
    const limiter = createRateLimiter({ windowMs: 10_000, maxRequests: 3 });

    const r1 = limiter.check("ip:1", 1000);
    const r2 = limiter.check("ip:1", 2000);
    const r3 = limiter.check("ip:1", 3000);
    const r4 = limiter.check("ip:1", 4000);

    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(2);
    expect(r2.allowed).toBe(true);
    expect(r2.remaining).toBe(1);
    expect(r3.allowed).toBe(true);
    expect(r3.remaining).toBe(0);

    expect(r4.allowed).toBe(false);
    expect(r4.remaining).toBe(0);
    expect(r4.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    // Different key is independent
    expect(limiter.check("ip:2", 4000).allowed).toBe(true);

    // After oldest timestamp (1000) slides out at 11001, a slot opens
    const r5 = limiter.check("ip:1", 11001);
    expect(r5.allowed).toBe(true);
  });

  it("supports reset and shared namespace helper", () => {
    const res1 = checkRateLimit("test-ns", "k1", {
      windowMs: 5000,
      maxRequests: 1,
    }, 100);
    const res2 = checkRateLimit("test-ns", "k1", {
      windowMs: 5000,
      maxRequests: 1,
    }, 200);
    expect(res1.allowed).toBe(true);
    expect(res2.allowed).toBe(false);
  });
});
