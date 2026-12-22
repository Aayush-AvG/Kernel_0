import type { Metadata } from "next";
import TrackingShareClient from "@/components/tracking/tracking-share-client";

export const metadata: Metadata = {
  title: "Share route location | Kernel0",
  robots: { index: false, follow: false },
};

export default async function TrackingSharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <TrackingShareClient token={token} />;
}
