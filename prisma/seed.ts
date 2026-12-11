import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { PrismaClient, UserRole } from "../src/generated/prisma/client";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL environment variable is not set");
}

const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  const org = await prisma.organization.upsert({
    where: { slug: "parkshine" },
    update: { name: "ParkShine" },
    create: {
      name: "ParkShine",
      slug: "parkshine",
    },
  });

  const location = await prisma.location.upsert({
    where: { slug: "bhive-brigade" },
    update: {
      organizationId: org.id,
      name: "BHIVE Brigade",
      address: "BHIVE Workspace, Brigade Road, Bengaluru",
      timezone: "Asia/Kolkata",
      isActive: true,
    },
    create: {
      organizationId: org.id,
      name: "BHIVE Brigade",
      slug: "bhive-brigade",
      address: "BHIVE Workspace, Brigade Road, Bengaluru",
      timezone: "Asia/Kolkata",
      isActive: true,
    },
  });

  // Sunday (0) closed; Monday–Saturday (1..6) open 09:30–18:30
  for (let dayOfWeek = 0; dayOfWeek <= 6; dayOfWeek++) {
    const isOpen = dayOfWeek >= 1 && dayOfWeek <= 6;
    await prisma.locationSchedule.upsert({
      where: {
        locationId_dayOfWeek: {
          locationId: location.id,
          dayOfWeek,
        },
      },
      update: {
        isOpen,
        openTime: "09:30",
        closeTime: "18:30",
        slotIntervalMinutes: 30,
        bufferMinutes: 10,
        maxConcurrentBookings: 2,
      },
      create: {
        locationId: location.id,
        dayOfWeek,
        isOpen,
        openTime: "09:30",
        closeTime: "18:30",
        slotIntervalMinutes: 30,
        bufferMinutes: 10,
        maxConcurrentBookings: 2,
      },
    });
  }

  const services = [
    {
      slug: "exterior-waterless",
      name: "Exterior Waterless",
      description:
        "Eco-friendly polymer waterless wash, microfiber buffing, glass wipe, and tyre dressing.",
      pricePaise: 29900,
      durationMinutes: 25,
      isRecurringPlan: false,
      washesPerMonth: null,
      sortOrder: 1,
    },
    {
      slug: "exterior-interior",
      name: "Exterior + Interior",
      description:
        "Complete waterless exterior shine plus interior vacuuming, dashboard conditioning, and mat cleaning.",
      pricePaise: 49900,
      durationMinutes: 45,
      isRecurringPlan: false,
      washesPerMonth: null,
      sortOrder: 2,
    },
    {
      slug: "monthly-plan",
      name: "Monthly Plan",
      description:
        "Scheduled monthly care subscription with 4 exterior waterless washes per month at your bay.",
      pricePaise: 99900,
      durationMinutes: 25,
      isRecurringPlan: true,
      washesPerMonth: 4,
      sortOrder: 3,
    },
  ];

  for (const svc of services) {
    await prisma.service.upsert({
      where: { slug: svc.slug },
      update: {
        organizationId: org.id,
        name: svc.name,
        description: svc.description,
        pricePaise: svc.pricePaise,
        durationMinutes: svc.durationMinutes,
        isRecurringPlan: svc.isRecurringPlan,
        washesPerMonth: svc.washesPerMonth,
        isActive: true,
        sortOrder: svc.sortOrder,
      },
      create: {
        organizationId: org.id,
        slug: svc.slug,
        name: svc.name,
        description: svc.description,
        pricePaise: svc.pricePaise,
        durationMinutes: svc.durationMinutes,
        isRecurringPlan: svc.isRecurringPlan,
        washesPerMonth: svc.washesPerMonth,
        isActive: true,
        sortOrder: svc.sortOrder,
      },
    });
  }

  const adminPasswordHash = await bcrypt.hash("Admin@1234", 10);
  const staffPasswordHash = await bcrypt.hash("Staff@1234", 10);

  await prisma.user.upsert({
    where: { email: "admin@parkshine.in" },
    update: {
      name: "ParkShine Admin",
      passwordHash: adminPasswordHash,
      role: UserRole.ADMIN,
      locationId: location.id,
      isActive: true,
    },
    create: {
      email: "admin@parkshine.in",
      name: "ParkShine Admin",
      passwordHash: adminPasswordHash,
      role: UserRole.ADMIN,
      locationId: location.id,
      isActive: true,
    },
  });

  const staffMembers = [
    {
      email: "staff1@parkshine.in",
      name: "Ramesh Kumar",
    },
    {
      email: "staff2@parkshine.in",
      name: "Suresh Nair",
    },
  ];

  for (const staff of staffMembers) {
    await prisma.user.upsert({
      where: { email: staff.email },
      update: {
        name: staff.name,
        passwordHash: staffPasswordHash,
        role: UserRole.STAFF,
        locationId: location.id,
        isActive: true,
      },
      create: {
        email: staff.email,
        name: staff.name,
        passwordHash: staffPasswordHash,
        role: UserRole.STAFF,
        locationId: location.id,
        isActive: true,
      },
    });
  }

  console.log("Seed completed: ParkShine / BHIVE Brigade / 3 services / 1 admin / 2 staff");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
