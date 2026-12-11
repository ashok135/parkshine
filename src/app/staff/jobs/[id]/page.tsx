import { StaffJobDetail } from "@/components/staff/staff-job-detail";

export const instant = false;

export default async function StaffJobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <StaffJobDetail jobId={id} />;
}
