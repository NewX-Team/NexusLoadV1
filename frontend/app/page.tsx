import type { Metadata } from "next";
import { LandingPageContent } from "@/components/LandingPageContent";

export const metadata: Metadata = {
  title: "Nexus Load — Logistics Network Platform",
  description:
    "Nexus Load menghubungkan kebutuhan pengiriman dengan kapasitas armada yang tersedia, membantu perusahaan mengelola perjalanan dan menemukan peluang muatan balik.",
};

export default function HomePage() {
  return <LandingPageContent />;
}
