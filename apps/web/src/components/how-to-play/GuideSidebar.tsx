"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface GuideSectionItem {
  id: string;
  step: string;
  label: string;
}

export interface GuideSidebarProps {
  sections: readonly GuideSectionItem[];
}

export function GuideSidebar({ sections }: GuideSidebarProps) {
  const [activeId, setActiveId] = useState<string>(sections[0]?.id ?? "");

  useEffect(() => {
    if (sections.length === 0 || typeof window === "undefined") {
      return;
    }

    const elements = sections
      .map((section) => document.getElementById(section.id))
      .filter((el): el is HTMLElement => el !== null);

    if (elements.length === 0) {
      return;
    }

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          const visible = entries
            .filter((entry) => entry.isIntersecting)
            .sort(
              (a, b) =>
                a.boundingClientRect.top - b.boundingClientRect.top
            );
          if (visible[0]?.target.id) {
            setActiveId(visible[0].target.id);
          }
        },
        {
          rootMargin: "-15% 0px -65% 0px",
          threshold: 0,
        }
      );

      for (const el of elements) {
        observer.observe(el);
      }
    }

    function handleScroll() {
      const nearBottom =
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 48;
      if (nearBottom) {
        const last = sections[sections.length - 1];
        if (last) {
          setActiveId(last.id);
        }
      }
    }

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener("scroll", handleScroll);
    };
  }, [sections]);

  const activeIndex = Math.max(
    0,
    sections.findIndex((section) => section.id === activeId)
  );
  const progressPct =
    sections.length > 0
      ? Math.round(((activeIndex + 1) / sections.length) * 100)
      : 0;

  return (
    <aside className="sticky top-0 z-20 min-w-0 lg:top-8 lg:self-start">
      <nav
        aria-label="Guide sections"
        className="rounded-lg border border-border bg-[var(--surface-panel)] p-3 lg:p-4"
      >
        <div className="mb-2 space-y-1.5 lg:mb-3 lg:space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-foreground">Guide Progress</span>
            <span className="font-mono tabular-nums text-muted-foreground">
              {activeIndex + 1} / {sections.length}
            </span>
          </div>
          <div
            className="h-1.5 w-full overflow-hidden rounded-full bg-secondary"
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Guide reading progress"
          >
            <div
              className="h-full rounded-full bg-primary transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        <ol className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:gap-1 lg:overflow-visible lg:pb-0">
          {sections.map((section, index) => {
            const isActive = index === activeIndex;
            const isCompleted = index < activeIndex;

            return (
              <li key={section.id} className="shrink-0 lg:shrink">
                <a
                  href={`#${section.id}`}
                  onClick={() => setActiveId(section.id)}
                  aria-current={isActive ? "step" : undefined}
                  className={cn(
                    "flex items-center gap-2.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isActive
                      ? "border-primary/60 bg-primary/15 text-foreground"
                      : isCompleted
                        ? "border-transparent bg-background/40 text-muted-foreground hover:border-border hover:text-foreground"
                        : "border-transparent text-muted-foreground hover:border-border hover:bg-background/40 hover:text-foreground"
                  )}
                >
                  <span
                    className={cn(
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border font-mono text-[10px] font-semibold transition-colors",
                      isActive
                        ? "border-primary bg-primary text-primary-foreground"
                        : isCompleted
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-400"
                          : "border-border bg-background text-muted-foreground"
                    )}
                  >
                    {isCompleted ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      section.step
                    )}
                  </span>
                  <span className="whitespace-nowrap lg:truncate">
                    {section.label}
                  </span>
                </a>
              </li>
            );
          })}
        </ol>
      </nav>
    </aside>
  );
}
