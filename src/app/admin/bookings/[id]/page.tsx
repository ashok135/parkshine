import { BookingDetail } from "@/components/admin/booking-detail";

export const instant = false;

export default async function AdminBookingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BookingDetail bookingId={id} />;
}
