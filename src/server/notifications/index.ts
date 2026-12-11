export type NotificationEvent =
  | "BOOKING_CONFIRMED"
  | "BOOKING_ASSIGNED"
  | "WASH_STARTED"
  | "WASH_COMPLETED"
  | "PAYMENT_CONFIRMED"
  | "STAFF_JOB_ALERT"
  | "ADMIN_BOOKING_ALERT";

export interface NotificationPayload {
  event: NotificationEvent;
  recipientPhone: string;
  customerName?: string;
  bookingCode: string;
  locationName?: string;
  serviceName?: string;
  scheduledAtIst?: string;
  amountInr?: string;
  staffName?: string;
  trackingUrl?: string;
  metadata?: Record<string, unknown>;
}

export interface NotificationResult {
  sent: boolean;
  channel: "whatsapp" | "console";
  messageId?: string;
  error?: string;
}

export interface NotificationAdapter {
  send(payload: NotificationPayload): Promise<NotificationResult>;
}

function normalizeWhatsAppPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) {
    return `91${digits}`;
  }
  return digits;
}

function buildMessageBody(payload: NotificationPayload): string {
  const greeting = payload.customerName ? `Hi ${payload.customerName},` : "Hi,";
  const locationPart = payload.locationName
    ? ` at ${payload.locationName}`
    : "";

  switch (payload.event) {
    case "BOOKING_CONFIRMED":
      return `${greeting} your ParkShine wash (${payload.bookingCode}) is confirmed${locationPart}${payload.scheduledAtIst ? ` for ${payload.scheduledAtIst}` : ""}.${payload.trackingUrl ? ` Track: ${payload.trackingUrl}` : ""}`;
    case "BOOKING_ASSIGNED":
      return `${greeting} ${payload.staffName ?? "a ParkShine specialist"} has been assigned to your booking ${payload.bookingCode}.`;
    case "WASH_STARTED":
      return `${greeting} your car wash (${payload.bookingCode}) has started${locationPart}.`;
    case "WASH_COMPLETED":
      return `${greeting} your car wash (${payload.bookingCode}) is complete!${payload.amountInr ? ` Amount due: ${payload.amountInr}.` : ""}${payload.trackingUrl ? ` View before/after photos: ${payload.trackingUrl}` : ""}`;
    case "PAYMENT_CONFIRMED":
      return `${greeting} payment${payload.amountInr ? ` of ${payload.amountInr}` : ""} for booking ${payload.bookingCode} is confirmed. Thank you for choosing ParkShine!`;
    case "STAFF_JOB_ALERT":
      return `Hi ${payload.staffName ?? "Team"}, new job ${payload.bookingCode} assigned to you${locationPart}${payload.scheduledAtIst ? ` for ${payload.scheduledAtIst}` : ""}.${payload.serviceName ? ` Package: ${payload.serviceName}.` : ""}${payload.trackingUrl ? ` Open job: ${payload.trackingUrl}` : ""}`;
    case "ADMIN_BOOKING_ALERT":
      return `ParkShine Alert: New booking ${payload.bookingCode}${locationPart}${payload.scheduledAtIst ? ` (${payload.scheduledAtIst})` : ""}. ${payload.staffName ? `Auto-assigned to ${payload.staffName}.` : "Awaiting staff assignment."}${payload.trackingUrl ? ` View: ${payload.trackingUrl}` : ""}`;
  }
}

class WhatsAppNotificationAdapter implements NotificationAdapter {
  constructor(
    private readonly token: string,
    private readonly phoneId: string
  ) {}

  async send(payload: NotificationPayload): Promise<NotificationResult> {
    const to = normalizeWhatsAppPhone(payload.recipientPhone);
    const body = buildMessageBody(payload);

    try {
      const response = await fetch(
        `https://graph.facebook.com/v21.0/${this.phoneId}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to,
            type: "text",
            text: { body },
          }),
        }
      );

      if (!response.ok) {
        const errorBody = await response.text().catch(() => "");
        return {
          sent: false,
          channel: "whatsapp",
          error: `WhatsApp API error ${response.status}: ${errorBody}`,
        };
      }

      const data = (await response.json()) as {
        messages?: Array<{ id?: string }>;
      };

      return {
        sent: true,
        channel: "whatsapp",
        messageId: data.messages?.[0]?.id,
      };
    } catch (error) {
      return {
        sent: false,
        channel: "whatsapp",
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

class ConsoleNotificationAdapter implements NotificationAdapter {
  async send(payload: NotificationPayload): Promise<NotificationResult> {
    const message = buildMessageBody(payload);
    console.info(
      "[ParkShine:Notification]",
      JSON.stringify({
        event: payload.event,
        to: payload.recipientPhone,
        bookingCode: payload.bookingCode,
        message,
        metadata: payload.metadata,
        timestamp: new Date().toISOString(),
      })
    );

    return {
      sent: true,
      channel: "console",
      messageId: `dev-${Date.now()}`,
    };
  }
}

export function getNotificationAdapter(): NotificationAdapter {
  const token = process.env.WHATSAPP_TOKEN?.trim();
  const phoneId = process.env.WHATSAPP_PHONE_ID?.trim();

  if (token && phoneId) {
    return new WhatsAppNotificationAdapter(token, phoneId);
  }

  return new ConsoleNotificationAdapter();
}

export async function sendNotification(
  payload: NotificationPayload
): Promise<NotificationResult> {
  return getNotificationAdapter().send(payload);
}
