import type { MetadataRoute } from "next";
import { PUZZLE_MISSIONS } from "@/lib/puzzles";
import { resolveSiteOrigin } from "@/lib/siteUrl";

const SITE_URL = resolveSiteOrigin();
const FALLBACK_BUILD_DATE = "2026-12-13T00:00:00.000Z";
const parsedBuildDate = process.env.NEXT_PUBLIC_BUILD_DATE
  ? new Date(process.env.NEXT_PUBLIC_BUILD_DATE)
  : null;
const LAST_MODIFIED =
  parsedBuildDate && !Number.isNaN(parsedBuildDate.getTime())
    ? parsedBuildDate
    : new Date(FALLBACK_BUILD_DATE);

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: `${SITE_URL}/`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "weekly",
      priority: 1.0,
    },
    {
      url: `${SITE_URL}/how-to-play`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${SITE_URL}/puzzles`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${SITE_URL}/replay`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    ...PUZZLE_MISSIONS.map((mission) => ({
      url: `${SITE_URL}/puzzles/${mission.id}`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
  ];
}
