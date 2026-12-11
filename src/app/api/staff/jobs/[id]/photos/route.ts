import { NextRequest, NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import {
  BookingStatus,
  PhotoType,
  UserRole,
  prisma,
} from "@/server/db/prisma";
import {
  DATABASE_UNAVAILABLE_CODE,
  DATABASE_UNAVAILABLE_MESSAGE,
  isDatabaseUnavailableError,
} from "@/server/db/errors";
import {
  AuthError,
  authErrorResponse,
  requireRole,
} from "@/server/auth/session";
import {
  StorageValidationError,
  uploadPrivatePhoto,
} from "@/server/storage";
import { logAudit } from "@/server/services/audit";
import { findStaffAssignedBooking, jsonError } from "../../../_helpers";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireRole([UserRole.STAFF]);
    const { id } = await context.params;

    const booking = await findStaffAssignedBooking(id, user.id);
    if (!booking) {
      return jsonError(404, "NOT_FOUND", "Assigned job not found.");
    }

    if (
      booking.status !== BookingStatus.ASSIGNED &&
      booking.status !== BookingStatus.IN_PROGRESS
    ) {
      return jsonError(
        409,
        "INVALID_STATUS",
        `Cannot upload photos when booking is ${booking.status}.`
      );
    }

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return jsonError(
        400,
        "INVALID_FORM_DATA",
        "Request must be multipart/form-data."
      );
    }

    const fileEntry = formData.get("file");
    const typeEntry = formData.get("type");
    const captionEntry = formData.get("caption");

    if (!(fileEntry instanceof File)) {
      return jsonError(400, "FILE_REQUIRED", "A photo file is required.");
    }

    if (
      typeof typeEntry !== "string" ||
      (typeEntry !== PhotoType.BEFORE && typeEntry !== PhotoType.AFTER)
    ) {
      return jsonError(
        400,
        "INVALID_PHOTO_TYPE",
        "Photo type must be BEFORE or AFTER."
      );
    }

    const caption =
      typeof captionEntry === "string" && captionEntry.trim().length > 0
        ? captionEntry.trim().slice(0, 200)
        : null;

    const arrayBuffer = await fileEntry.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const uploaded = await uploadPrivatePhoto({
      buffer,
      mimeType: fileEntry.type || "application/octet-stream",
      bookingId: booking.id,
      photoType: typeEntry,
    });

    const ipAddress =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;

    const photo = await prisma.$transaction(async (tx) => {
      const created = await tx.bookingPhoto.create({
        data: {
          bookingId: booking.id,
          uploadedById: user.id,
          type: typeEntry,
          url: uploaded.url,
          caption,
        },
      });

      await logAudit(
        {
          actorId: user.id,
          action: "STAFF_PHOTO_UPLOADED",
          entityType: "BOOKING_PHOTO",
          entityId: created.id,
          metadata: {
            bookingId: booking.id,
            bookingCode: booking.bookingCode,
            photoType: typeEntry,
            mimeType: uploaded.mimeType,
            sizeBytes: uploaded.sizeBytes,
          },
          ipAddress,
        },
        tx
      );

      return created;
    });

    return NextResponse.json(
      {
        data: {
          photo: {
            id: photo.id,
            type: photo.type,
            url: `/api/photos/${photo.id}`,
            caption: photo.caption,
            createdAt: photo.createdAt.toISOString(),
          },
        },
      },
      { status: 201 }
    );
  } catch (error) {
    unstable_rethrow(error);

    if (error instanceof AuthError) {
      return authErrorResponse(error);
    }
    if (error instanceof StorageValidationError) {
      return jsonError(400, "VALIDATION_ERROR", error.message);
    }
    if (isDatabaseUnavailableError(error)) {
      console.error(
        "[POST /api/staff/jobs/[id]/photos] Database unavailable:",
        error
      );
      return jsonError(
        503,
        DATABASE_UNAVAILABLE_CODE,
        DATABASE_UNAVAILABLE_MESSAGE
      );
    }
    console.error("[POST /api/staff/jobs/[id]/photos] Unexpected error:", error);
    return jsonError(500, "INTERNAL_ERROR", "Failed to upload photo.");
  }
}
