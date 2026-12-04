import type { MetadataRoute } from "next";
import { resolveSiteOrigin } from "@/lib/siteUrl";

const SITE_URL = resolveSiteOrigin();

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: `${SITE_URL}/`,
      changeFrequency: "weekly",
      priority: 1.0,
    },
    {
      url: `${SITE_URL}/how-to-play`,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${SITE_URL}/puzzles`,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${SITE_URL}/replay`,
      changeFrequency: "monthly",
      priority: 0.6,
    },
  ];
}
