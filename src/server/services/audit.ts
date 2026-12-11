import { Prisma, prisma } from "@/server/db/prisma";

export interface LogAuditInput {
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Prisma.InputJsonValue | null;
  ipAddress?: string | null;
}

type DbClient = Prisma.TransactionClient | typeof prisma;

/**
 * Writes an immutable audit log entry. Accepts an optional Prisma transaction
 * client so callers can record audits atomically alongside domain mutations.
 */
export async function logAudit(
  input: LogAuditInput,
  tx?: DbClient
): Promise<void> {
  const client = tx ?? prisma;

  await client.auditLog.create({
    data: {
      actorId: input.actorId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      metadata:
        input.metadata === undefined || input.metadata === null
          ? Prisma.JsonNull
          : input.metadata,
      ipAddress: input.ipAddress ?? null,
    },
  });
}
