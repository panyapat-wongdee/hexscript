import type { MetadataRoute } from "next";
import { resolveSiteOrigin } from "@/lib/siteUrl";

const SITE_URL = resolveSiteOrigin();
const FALLBACK_BUILD_DATE = "2026-12-09T00:00:00.000Z";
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
  ];
}
