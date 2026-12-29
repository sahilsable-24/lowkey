import type { Metadata } from "next";
import { RequestsView } from "@/components/friends/requests-view";

export const metadata: Metadata = { title: "Requests | LowKey" };

export default function RequestsPage() {
  return <RequestsView />;
}
