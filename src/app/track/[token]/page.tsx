import type { Metadata } from "next";
import TrackingViewerClient from "@/components/tracking/tracking-viewer-client";

export const metadata: Metadata = {
  title: "Route tracking | Kernel0",
  robots: { index: false, follow: false },
};

export default async function TrackingViewerPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <TrackingViewerClient token={token} />;
}
