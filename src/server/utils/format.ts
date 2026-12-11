export const IST_TIMEZONE = "Asia/Kolkata";

function toValidDate(input: Date | string | number): Date {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date input: ${String(input)}`);
  }
  return date;
}

/**
 * Formats an integer amount in paise as an Indian Rupee (INR ₹) string.
 */
export function formatInrFromPaise(
  paise: number,
  options?: { showDecimals?: boolean }
): string {
  if (!Number.isFinite(paise)) {
    throw new Error(`Invalid paise amount: ${String(paise)}`);
  }

  const roundedPaise = Math.round(paise);
  const rupees = roundedPaise / 100;
  const hasFractionalRupees = roundedPaise % 100 !== 0;
  const showDecimals = options?.showDecimals ?? hasFractionalRupees;

  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(rupees);
}

/**
 * Formats a date as `DD MMM YYYY` in Asia/Kolkata (IST).
 */
export function formatIstDate(input: Date | string | number): string {
  const date = toValidDate(input);
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

/**
 * Formats a time as `hh:mm AM/PM` in Asia/Kolkata (IST).
 */
export function formatIstTime(input: Date | string | number): string {
  const date = toValidDate(input);
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

/**
 * Formats a date and time in Asia/Kolkata (IST).
 */
export function formatIstDateTime(input: Date | string | number): string {
  return `${formatIstDate(input)}, ${formatIstTime(input)}`;
}

/**
 * Returns `YYYY-MM-DD` for the given date in Asia/Kolkata (IST).
 */
export function formatIstDateKey(input: Date | string | number): string {
  const date = toValidDate(input);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
