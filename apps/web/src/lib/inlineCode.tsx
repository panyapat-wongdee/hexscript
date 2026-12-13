import type { ReactNode } from "react";

const INLINE_CODE_SPLIT_RE = /(`[^`]+`)/g;

/**
 * Splits a string on backtick-delimited inline code spans and renders them
 * as styled `<code>` pills while leaving surrounding plain text intact.
 */
export function renderInlineCode(text: string): ReactNode {
  if (!text.includes("`")) {
    return text;
  }
  const parts = text.split(INLINE_CODE_SPLIT_RE);
  return parts.map((part, idx) => {
    if (part.length >= 2 && part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={idx}
          className="rounded bg-[var(--surface-elevated)] px-1 py-0.5 font-mono text-[11px] text-primary"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}
