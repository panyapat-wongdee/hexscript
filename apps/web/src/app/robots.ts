import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/how-to-play", "/puzzles", "/replay"],
      disallow: ["/play/"],
    },
  };
}
