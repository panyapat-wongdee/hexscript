"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface CockpitTabItem<T extends string = string> {
  id: T;
  label: string;
  icon: ReactNode;
  badge?: number;
  disabled?: boolean;
}

export interface CockpitTabsProps<T extends string = string> {
  ariaLabel: string;
  testId?: string;
  idPrefix: string;
  tabs: readonly CockpitTabItem<T>[];
  activeTab: T;
  onSelectTab: (id: T) => void;
  rightSlot?: ReactNode;
}

/**
 * Shared hairline tablist for the Tactical IDE Cockpit right pane with
 * roving tabIndex and Arrow/Home/End keyboard navigation.
 */
export function CockpitTabs<T extends string>({
  ariaLabel,
  testId,
  idPrefix,
  tabs,
  activeTab,
  onSelectTab,
  rightSlot,
}: CockpitTabsProps<T>) {
  const enabledTabs = tabs.filter((tab) => !tab.disabled);

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      data-testid={testId}
      className="flex h-9 shrink-0 items-center justify-between border-b border-border bg-[var(--surface-panel)] px-2"
    >
      <div className="flex items-center gap-1">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`${idPrefix}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`${idPrefix}-panel-${tab.id}`}
              disabled={tab.disabled}
              tabIndex={isActive ? 0 : -1}
              onClick={() => onSelectTab(tab.id)}
              onKeyDown={(event) => {
                if (enabledTabs.length <= 1) {
                  return;
                }
                const enabledIdx = enabledTabs.findIndex((t) => t.id === tab.id);
                if (enabledIdx < 0) {
                  return;
                }
                let nextIndex: number | null = null;
                if (event.key === "ArrowRight") {
                  nextIndex = (enabledIdx + 1) % enabledTabs.length;
                } else if (event.key === "ArrowLeft") {
                  nextIndex =
                    (enabledIdx - 1 + enabledTabs.length) % enabledTabs.length;
                } else if (event.key === "Home") {
                  nextIndex = 0;
                } else if (event.key === "End") {
                  nextIndex = enabledTabs.length - 1;
                }
                if (nextIndex !== null) {
                  event.preventDefault();
                  const nextTab = enabledTabs[nextIndex]!;
                  onSelectTab(nextTab.id);
                  document
                    .getElementById(`${idPrefix}-tab-${nextTab.id}`)
                    ?.focus();
                }
              }}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40",
                isActive
                  ? "bg-[var(--surface-elevated)] text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {tab.icon}
              {tab.label}
              {tab.badge !== undefined && tab.badge > 0 && (
                <span className="rounded bg-[var(--surface-canvas)] px-1 font-mono text-[10px] tabular-nums text-muted-foreground">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {rightSlot}
    </div>
  );
}
