import { GuestReview } from "@/components/GuestReview";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <GuestReview token={token} />;
}
