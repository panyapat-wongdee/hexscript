# HexScript Phase 2 — Board Performance, Editor DX, Audio/HUD & Mobile UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver 60fps-feel `HexBoard` rendering and camera controls, upgrade Monaco Editor DX (Hover Docs, context-aware autocomplete, full-token diagnostics, non-intrusive execution scroll), surface City Center HP and ActionFeed filters in HUD, polish Web Audio, and add a responsive Mobile/Tablet tabbed workspace.

**Architecture:** Frontend-focused (`apps/web`) modular refactor: extract memoized `<HexTileGrid>` + decoupled hover tooltip inside `HexBoard`, register Monaco HoverProvider & smart completions in `hexscriptLanguage.ts`, enhance `PlayWorkspace` / `PuzzleWorkspace` with `< lg` responsive tab/dropdown layouts, and upgrade `sound.ts` + HUD components.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind CSS, Monaco Editor, Web Audio API, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-03-gameplay-stability-ux-v2-design.md` (Section 5)

## Global Constraints
- Frontend-only phase: no breaking changes to backend REST/STOMP contracts.
- Preserve accessibility (`aria-pressed`, `aria-expanded`, `role="status"`, keyboard navigation) and `prefers-reduced-motion: reduce`.
- Verification commands: `npm.cmd --prefix apps/web run lint`, `typecheck`, `test:run`, and `next build --webpack`.

## Review Focus
- **Small board (8×8) zoom-in from `100%` to `125%`:** SVG rendered pixel width must strictly increase, never shrink (tested in Task 1).
- **Normal vertical page scrolling over `HexBoard`:** Plain wheel events without `Ctrl`/`Meta` must NOT call `preventDefault()` (tested in Task 1).
- **Typing invalid syntax rapidly in Monaco:** Diagnostics badge must NOT flicker green (`"No syntax issues"`) during the 200ms debounce window (tested in Task 3).
- **Editing draft during `EXECUTING`:** Incoming execution steps must NOT call `editor.revealLineInCenter` while editor has focus or dirty draft (tested in Task 3).
- **Mobile viewport (`< 1024px`) in `PlayWorkspace`:** Switching between `Board`, `Code`, and `Intel` tabs must preserve unsaved `draftPlan` and `selectedTile` (tested in Task 5).

---

### Task 1: `HexBoard` Memoization, Zoom/Pinch Camera, Compass/Coord Overlays & `TileInspector`

**Files:**
- Modify: `apps/web/src/components/game/HexBoard.tsx`
- Modify: `apps/web/src/components/game/TileInspector.tsx`
- Modify: `apps/web/src/app/globals.css`
- Test: `apps/web/src/components/game/__tests__/HexBoard.test.tsx`, `apps/web/src/components/game/__tests__/TileInspector.test.tsx` (create if absent)

**Interfaces:**
- Produces:
  - `HexBoard` accepts `playbackSpeed?: PlaybackSpeed` (scales VFX duration) and exposes toolbar toggles `Coords` and `Compass` (persisted in `localStorage`).
  - `TileInspector` accepts optional `viewerCrewCoord?: Coord | null` and renders hex distance, `relocate` cost (`5 * dist + 10`), and Copy `(r,c)` button.

- [ ] **Step 1: Write failing tests in `HexBoard.test.tsx` & `TileInspector.test.tsx`**

- `HexBoard.test.tsx`:
  - `zoomInStrictlyIncreasesWidthOnSmallBoard`: render 8×8 board in a mocked `800px` container, click Zoom In (`100% -> 125%`), assert SVG `style.width` increases from `800px` to `1000px`.
  - `plainWheelDoesNotPreventDefaultWhileCtrlWheelZooms`: dispatch `wheel` without `ctrlKey` (assert `!defaultPrevented`), then with `ctrlKey: true` (assert `defaultPrevented` and zoom updates).
  - `togglesCoordsAndCompassOverlays`: click `Coords` and `Compass` toolbar buttons, assert `(r,c)` text and 6 compass direction badges (`1`..`6`) render around viewer crew.
- `TileInspector.test.tsx`:
  - `displaysDistanceAndRelocateCostFromViewerCrew`: pass tile `(4,5)` and `viewerCrewCoord = { row: 2, col: 5 }`, assert distance `2` and relocate cost `20` (`5*2+10`) render, and clicking Copy writes `"4, 5"` to clipboard.

- [ ] **Step 2: Run tests to verify failure**

Run: `npm.cmd --prefix apps/web run test:run -- src/components/game/__tests__/HexBoard.test.tsx src/components/game/__tests__/TileInspector.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `HexBoard`, `TileInspector` & `globals.css` improvements**

- `HexBoard.tsx`:
  - Memoize hex geometry by `(rows, cols)` via `useMemo`; extract `<HexTileGrid>` wrapped in `React.memo` without `hoveredCoord` prop; render hover tooltip in an `absolute` overlay outside `<HexTileGrid>`.
  - Measure container width via `ResizeObserver` (`baseFitWidth`) and always set SVG width to `baseFitWidth * zoom`.
  - Gate wheel zoom on `event.ctrlKey || event.metaKey`, adjust scroll offset around cursor coordinates, and add 2-pointer touch pinch-to-zoom handler.
  - Add `Coords` & `Compass` toolbar toggles persisted to `localStorage`.
  - Scale VFX duration by `playbackSpeed` (`X1: 650ms`, `X2: 350ms`, `X4: 180ms`, `INSTANT: 0ms`).
- `globals.css`: disable VFX animations under `@media (prefers-reduced-motion: reduce)`.
- `TileInspector.tsx`: compute hex distance from `viewerCrewCoord`, display `relocate` cost (`5 * dist + 10`), and add Copy `(r,c)` button.

- [ ] **Step 4: Run tests to verify pass**

Run: `npm.cmd --prefix apps/web run test:run -- src/components/game/__tests__/HexBoard.test.tsx src/components/game/__tests__/TileInspector.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/components/game/HexBoard.tsx apps/web/src/components/game/TileInspector.tsx apps/web/src/app/globals.css apps/web/src/components/game/__tests__
git commit -m "perf(web): memoize HexBoard, fix zoom/pinch camera, and add coords/compass overlays"
```

---

### Task 2: Fix `PuzzleWorkspace` Follow Action, VFX Origin & Keyboard Shortcuts

**Files:**
- Modify: `apps/web/src/components/puzzles/PuzzleWorkspace.tsx`
- Test: `apps/web/src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx`

**Interfaces:**
- Consumes: `HexBoard` `highlightedTile` and `playbackSpeed` props from Task 1.

- [ ] **Step 1: Write failing tests in `PuzzleWorkspace.test.tsx`**

- `followActionUpdatesHighlightedTileWithoutOverwritingSelectedTile`: select tile `(1,1)`, step execution with Follow Action enabled, assert `HexBoard` receives non-null `highlightedTile` matching acting crew while `selectedTile` stays `(1,1)`.
- `supportsKeyboardShortcutsSpaceAndN`: press `Space` to play/pause and `n` while paused to step.

- [ ] **Step 2: Run tests to verify failure**

Run: `npm.cmd --prefix apps/web run test:run -- src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Fix `PuzzleWorkspace.tsx`**

- Track separate `highlightedTile` state updated on step when `followAction === true` and pass it to `HexBoard` (plus `playbackSpeed={speed}`).
- Compute VFX `fromRow/fromCol` from `prev.seats[actingSeat]?.crewCoord` instead of hardcoding `seats[0]`.
- Wire `Space` (play/pause), `Ctrl+Enter` (run/validate), and `N` (step when paused) keyboard listeners (ignoring when Monaco/input is focused for `Space`/`N`).

- [ ] **Step 4: Run tests to verify pass**

Run: `npm.cmd --prefix apps/web run test:run -- src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/components/puzzles/PuzzleWorkspace.tsx apps/web/src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx
git commit -m "fix(puzzles): wire Follow Action highlightedTile, VFX origin, and shortcuts"
```

---

### Task 3: Monaco Editor DX — Hover Docs, Smart Completions, Full-Token Diagnostics & Non-Intrusive Scroll

**Files:**
- Modify: `apps/web/src/lib/hexscriptLanguage.ts`
- Modify: `apps/web/src/lib/hexscriptValidator.ts`
- Modify: `apps/web/src/stores/gameStore.ts`
- Modify: `apps/web/src/components/game/HexScriptEditor.tsx`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Test: `apps/web/src/lib/__tests__/hexscriptLanguage.test.ts`, `apps/web/src/lib/__tests__/hexscriptValidator.test.ts`, `apps/web/src/components/game/__tests__/HexScriptEditor.test.tsx`, `apps/web/src/stores/__tests__/gameStore.test.ts`

**Interfaces:**
- Produces:
  - `hexscriptValidator.ts` returns diagnostics with `endColumn` spanning the full token and `severity: "error" | "warning"` (warning on read-only built-in assignment).
  - `hexscriptLanguage.ts` registers `HoverProvider` + context-aware direction/snippet/user-variable `CompletionItemProvider`.
  - `HexScriptEditor` exposes Expand/Collapse toggle and non-intrusive `autoScrollExecutingLine` guard.

- [ ] **Step 1: Write failing tests**

- `hexscriptValidator.test.ts`:
  - `emitsWarningOnReadOnlyBuiltinAssignment`: validate `"budget = 10"`, assert 1 warning diagnostic spanning `"budget"` (`endColumn > startColumn + 1`).
  - `setsFullTokenEndColumnOnSyntaxError`: validate `"move invalidDir"`, assert `endColumn === startColumn + "invalidDir".length`.
- `hexscriptLanguage.test.ts`:
  - `providesHoverDocsForBuiltinsAndCommands`: invoke hover provider on `"relocate"` and `"nearby"`, assert markdown contents explain syntax & cost.
  - `prioritizesDirectionsAfterMoveKeyword`: invoke completion provider after `"move "`, assert directions `up..upleft` appear first.
- `gameStore.test.ts`:
  - `retainsPreviousDiagnosticsDuringDebounceWindow`: set invalid draft (error present), edit draft again before 200ms timer fires, assert `liveDiagnostics` is NOT cleared to `[]` mid-debounce.
- `HexScriptEditor.test.tsx`:
  - `doesNotCallRevealLineInCenterWhenEditorHasFocus`: simulate focused editor during `EXECUTING` line change, assert `revealLineInCenter` is not called; also test Expand toggle changes editor container height.

- [ ] **Step 2: Run tests to verify failure**

Run: `npm.cmd --prefix apps/web run test:run -- src/lib/__tests__/hexscriptLanguage.test.ts src/lib/__tests__/hexscriptValidator.test.ts src/components/game/__tests__/HexScriptEditor.test.tsx src/stores/__tests__/gameStore.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement Monaco DX & Diagnostics upgrades**

- `hexscriptValidator.ts`: add `endColumn` and `severity: "error" | "warning"` to diagnostic type; check assignment LHS against read-only built-in set (`budget`, `rows`, `cols`, `currow`, `curcol`, `deposit`, `int`, `maxdeposit`, `random`, `opponent`, `turn`, `terrain`, `owner`, `centerdeposit`, `ownedcount`) and emit warning.
- `hexscriptLanguage.ts`: register `HoverProvider`, upgrade `CompletionItemProvider` with context-aware direction ranking, `InsertAsSnippet` templates for `if`/`while`, and buffer identifier extraction; map `severity` + `endColumn` in `toMonacoMarkers`.
- `gameStore.ts`: remove immediate `liveDiagnostics: []` clear in `setDraftPlan` (keep stale diagnostics until 200ms debounce resolves).
- `HexScriptEditor.tsx` & `PlayWorkspace.tsx`: guard `revealLineInCenter` with `!editor.hasTextFocus() && !isDraftDirty && autoScrollLine`; load `savedScripts` in state lazy initializer; add Expand/Collapse toggle (`340px` ↔ `65vh`); add optional debounced (500ms) **Auto-Simulate** toggle in `PlayWorkspace`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npm.cmd --prefix apps/web run test:run -- src/lib/__tests__/hexscriptLanguage.test.ts src/lib/__tests__/hexscriptValidator.test.ts src/components/game/__tests__/HexScriptEditor.test.tsx src/stores/__tests__/gameStore.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/hexscriptLanguage.ts apps/web/src/lib/hexscriptValidator.ts apps/web/src/stores/gameStore.ts apps/web/src/components/game/HexScriptEditor.tsx apps/web/src/components/game/PlayWorkspace.tsx apps/web/src/**/__tests__
git commit -m "feat(editor): add Monaco hover docs, smart completions, full-token warnings, and scroll guard"
```

---

### Task 4: HUD Center HP, ActionFeed Filters, Audio Volume/Cues & Phase Labels

**Files:**
- Modify: `apps/web/src/components/game/PlayerHudCards.tsx`
- Modify: `apps/web/src/components/game/ActionFeed.tsx`
- Modify: `apps/web/src/components/game/PlaybackControls.tsx`
- Modify: `apps/web/src/components/game/MatchHeader.tsx`
- Modify: `apps/web/src/lib/sound.ts`
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Modify: `apps/web/src/components/puzzles/PuzzleWorkspace.tsx`
- Test: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`, `apps/web/src/lib/__tests__/sound.test.ts` (create if absent)

**Interfaces:**
- Produces:
  - `PlayerHudCards` accepts `onFocusTile?: (coord: Coord) => void` and displays `centerDeposit` HP bar.
  - `sound.ts` exports `setSfxVolume(v: number)`, `getSfxVolume(): number`, `playTurnReady()`, `playUrgentTick()`.

- [ ] **Step 1: Write failing tests**

- `PlayWorkspace.test.tsx`:
  - `displaysCenterDepositHpInPlayerHudAndFocusesOnClick`: assert City Center HP renders in `PlayerHudCards` and clicking center coords focuses that tile.
  - `filtersActionFeedByCombatAndErrors`: click `Combat` filter pill -> only `SHOOT`/`DEFEAT` events show; click `Errors` -> only error/invalid events show.
  - `formatsPhaseLabelsInMatchHeader`: assert `"Initial Planning"` renders instead of raw `"INIT_PLANNING"`.
- `sound.test.ts`: verify `setSfxVolume(0.5)` persists to `localStorage`, clamps `[0, 1]`, and `playTurnReady` / `playUrgentTick` execute without throwing.

- [ ] **Step 2: Run tests to verify failure**

Run: `npm.cmd --prefix apps/web run test:run -- src/components/game/__tests__/PlayWorkspace.test.tsx src/lib/__tests__/sound.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement HUD, ActionFeed, Audio & Shortcuts polish**

- `PlayerHudCards.tsx`: display City Center deposit HP bar and clickable center coordinate button calling `onFocusTile`.
- `ActionFeed.tsx`: add filter pills (`All`, `Combat`, `Errors`, `Logs`), Turn N dividers, and `Copy Log` button.
- `PlaybackControls.tsx`: add disabled tooltip on `Step` (`"Pause playback to step one action at a time"`) and support `N` keyboard shortcut.
- `MatchHeader.tsx`: map phase enums to readable labels (`Waiting`, `Initial Planning`, `Executing`, `Revision`, `Game Over`).
- `sound.ts` + workspaces: unlock `AudioContext` on first `pointerdown`/`keydown`, add volume slider persisted in `localStorage`, wire `playTurnReady()` on entering planning/revision and `playUrgentTick()` when `< 15s` remain.

- [ ] **Step 4: Run tests to verify pass**

Run: `npm.cmd --prefix apps/web run test:run -- src/components/game/__tests__/PlayWorkspace.test.tsx src/lib/__tests__/sound.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/components/game apps/web/src/components/puzzles/PuzzleWorkspace.tsx apps/web/src/lib/sound.ts apps/web/src/lib/__tests__/sound.test.ts
git commit -m "feat(hud,audio): add center HP bar, ActionFeed filters, audio volume/cues, and readable phase labels"
```

---

### Task 5: Mobile & Tablet Responsive Tabbed Workspace (`< lg`)

**Files:**
- Modify: `apps/web/src/components/game/PlayWorkspace.tsx`
- Modify: `apps/web/src/components/puzzles/PuzzleWorkspace.tsx`
- Modify: `apps/web/src/components/game/MatchHeader.tsx`
- Modify: `apps/web/src/components/game/HexBoard.tsx`
- Test: `apps/web/src/components/game/__tests__/PlayWorkspace.test.tsx`, `apps/web/src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx`

**Interfaces:**
- Produces: Mobile `< lg` tab switcher (`Board` / `Code` / `Intel`) + sticky bottom action bar in `PlayWorkspace`, and compact mission selector dropdown + `lg` 2-col split in `PuzzleWorkspace`.

- [ ] **Step 1: Write failing tests**

- `PlayWorkspace.test.tsx`: `mobileTabSwitcherSwitchesBetweenBoardCodeAndIntelPreservingDraft` — render `PlayWorkspace`, locate mobile tab bar (`data-testid="mobile-workspace-tabs"`), switch `Board -> Code -> Intel -> Code`, verify draft state persists and sticky mobile CTA bar is present.
- `PuzzleWorkspace.test.tsx`: `rendersCompactMissionSelectorForMobileAndTwoColAtLg` — verify compact `<select>` mission picker changes active mission.

- [ ] **Step 2: Run tests to verify failure**

Run: `npm.cmd --prefix apps/web run test:run -- src/components/game/__tests__/PlayWorkspace.test.tsx src/components/puzzles/__tests__/PuzzleWorkspace.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement responsive layouts**

- `PlayWorkspace.tsx`: add `mobileTab: "board" | "code" | "intel"` state with a `lg:hidden` tab bar (`data-testid="mobile-workspace-tabs"`) controlling panel visibility via CSS classes (preserving mounted state/scroll) plus a sticky bottom bar (`lg:hidden`) with phase timer, `Simulate`, and primary CTA. Desktop (`lg:grid`) remains unchanged.
- `PuzzleWorkspace.tsx`: render compact `<select>` mission switcher (`lg:hidden`), keep `<aside>` for `hidden lg:block`, and change workspace split from `xl:grid-cols-...` to `lg:grid-cols-...`.
- `MatchHeader.tsx` & `HexBoard.tsx`: hide secondary button labels below `sm` (`hidden sm:inline`) with `aria-label` and `title`.

- [ ] **Step 4: Run full Phase 2 verification suite**

Run: `npm.cmd --prefix apps/web run lint`
Run: `npm.cmd --prefix apps/web run typecheck`
Run: `npm.cmd --prefix apps/web run test:run`
Run: `Set-Location apps/web; .\node_modules\.bin\next.cmd build --webpack`
Expected: All PASS, 0 errors, 0 warnings.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/components/game apps/web/src/components/puzzles
git commit -m "feat(ui): add mobile tabbed workspace, compact puzzle switcher, and responsive toolbars"
```
