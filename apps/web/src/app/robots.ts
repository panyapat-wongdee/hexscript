import type { MetadataRoute } from "next";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://hexscript.vercel.app").replace(
  /\/+$/,
  ""
);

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
