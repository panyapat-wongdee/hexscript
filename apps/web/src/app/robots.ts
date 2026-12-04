import type { MetadataRoute } from "next";
import { resolveSiteOrigin } from "@/lib/siteUrl";

const SITE_URL = resolveSiteOrigin();

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/how-to-play", "/puzzles", "/replay"],
      disallow: ["/play/"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
