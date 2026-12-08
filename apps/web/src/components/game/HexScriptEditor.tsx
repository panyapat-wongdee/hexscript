"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MutableRefObject,
} from "react";
import Editor, {
  loader,
  type Monaco,
  type OnMount,
} from "@monaco-editor/react";
import type * as MonacoTypes from "monaco-editor";
import {
  AlertTriangle,
  BookmarkPlus,
  BookOpen,
  CheckCircle2,
  Code2,
  Cpu,
  FlaskConical,
  Loader2,
  Maximize2,
  Minimize2,
  Play,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { HexScriptCheatSheet } from "@/components/game/HexScriptCheatSheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  HEXSCRIPT_LANGUAGE_ID,
  HEXSCRIPT_THEME_ID,
  registerHexScriptLanguage,
  toMonacoMarkers,
} from "@/lib/hexscriptLanguage";
import { DEFAULT_STARTER_SCRIPT, HEXSCRIPT_PRESETS } from "@/lib/presets";
import {
  deleteCustomScript,
  loadSavedScripts,
  saveCustomScript,
  type SavedScript,
} from "@/lib/storage";
import type { SimStep, TurnSimulationResult } from "@/lib/turnSimulator";
import type { SyntaxDiagnostic, TurnPhase } from "@/types/hexscript";

export interface ViewerTelemetry {
  budget: number | null;
  crewRow: number | null;
  crewCol: number | null;
  crewDeposit?: number | null;
  centerDeposit?: number | null;
}

export interface HexScriptEditorProps {
  value: string;
  onChange: (value: string) => void;
  diagnostics: SyntaxDiagnostic[];
  phase: TurnPhase;
  revCost: number;
  isDirty: boolean;
  canSubmit: boolean;
  submitting?: boolean;
  validating: boolean;
  onValidate: () => void;
  onSubmitPlan: () => void;
  onApplyPreset?: (script: string) => void;
  readOnly?: boolean;
  skipLocalMonacoBootstrap?: boolean;
  myVariables?: Record<string, number>;
  currentExecutingLine?: number | null;
  viewerTelemetry?: ViewerTelemetry;
  autoPlay?: boolean;
  onPauseAutoPlay?: () => void;
  onSimulate?: () => void;
  simulationPreview?: TurnSimulationResult | null;
  onClearSimulation?: () => void;
  onSelectSimStep?: (step: SimStep) => void;
  onViewSimOnBoard?: () => void;
  randomSeedValue?: number;
  onChangeRandomSeed?: (seed: number) => void;
  submitLabelOverride?: string;
  hideSubmitButton?: boolean;
  recentScriptError?: string | null;
}

function getSubmitButtonLabel(
  phase: TurnPhase,
  revCost: number,
  isDirty: boolean,
  submitting: boolean
): string {
  if (submitting) {
    return "Submitting...";
  }
  switch (phase) {
    case "INIT_PLANNING":
      return "Submit Initial Plan";
    case "REVISION":
      return isDirty ? `Revise Plan (-${revCost} budget)` : "Re-apply Plan (0 cost)";
    case "EXECUTING":
      return "Executing Turn...";
    case "GAME_OVER":
      return "Match Ended";
    case "LOBBY":
      return "Waiting for Match";
  }
}

function getSubmissionLockNote(
  phase: TurnPhase,
  canSubmit: boolean
): string | null {
  if (phase === "EXECUTING") {
    return "Turn executing — you can keep drafting and checking syntax; Submit unlocks when execution finishes.";
  }
  if (phase === "GAME_OVER") {
    return "Match ended. Plan editing and submission are locked.";
  }
  if (phase === "LOBBY") {
    return "Waiting for opponent to join before initial planning begins.";
  }
  if (!canSubmit) {
    return "Submission is locked until your turn. You can keep drafting and checking syntax locally.";
  }
  return null;
}

function applyExecutingLineDecorations(
  editor: MonacoTypes.editor.IStandaloneCodeEditor | null,
  decorationsRef: MutableRefObject<MonacoTypes.editor.IEditorDecorationsCollection | null>,
  line: number | null,
  shouldRevealLine: boolean
): void {
  if (!editor || typeof editor.createDecorationsCollection !== "function") {
    return;
  }
  if (!line || line <= 0) {
    decorationsRef.current?.clear();
    return;
  }
  const model = editor.getModel?.();
  const maxLines = model?.getLineCount?.() ?? line;
  const clampedLine = Math.min(Math.max(1, line), maxLines);
  const nextDecorations: MonacoTypes.editor.IModelDeltaDecoration[] = [
    {
      range: {
        startLineNumber: clampedLine,
        startColumn: 1,
        endLineNumber: clampedLine,
        endColumn: 1,
      },
      options: {
        isWholeLine: true,
        className: "hexscript-executing-line",
        glyphMarginClassName: "hexscript-executing-glyph",
      },
    },
  ];
  if (
    decorationsRef.current &&
    typeof decorationsRef.current.set === "function"
  ) {
    decorationsRef.current.set(nextDecorations);
  } else {
    decorationsRef.current?.clear();
    decorationsRef.current = editor.createDecorationsCollection(nextDecorations);
  }
  if (shouldRevealLine && !editor.hasTextFocus?.()) {
    editor.revealLineInCenter?.(clampedLine);
  }
}

export function HexScriptEditor({
  value,
  onChange,
  diagnostics,
  phase,
  revCost,
  isDirty,
  canSubmit,
  submitting = false,
  validating,
  onValidate,
  onSubmitPlan,
  onApplyPreset,
  readOnly = false,
  skipLocalMonacoBootstrap = false,
  myVariables,
  currentExecutingLine = null,
  viewerTelemetry,
  autoPlay = false,
  onPauseAutoPlay,
  onSimulate,
  simulationPreview = null,
  onClearSimulation,
  onSelectSimStep,
  onViewSimOnBoard,
  randomSeedValue = 0,
  onChangeRandomSeed,
  submitLabelOverride,
  hideSubmitButton = false,
  recentScriptError = null,
}: HexScriptEditorProps) {
  const [localMonacoReady, setLocalMonacoReady] = useState(false);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [showCheatSheet, setShowCheatSheet] = useState(false);
  const [showSaveBar, setShowSaveBar] = useState(false);
  const [saveScriptName, setSaveScriptName] = useState("");
  const [expanded, setExpanded] = useState(false);
  const isClient = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const [savedScriptsOverride, setSavedScriptsOverride] = useState<SavedScript[] | null>(null);
  const savedScripts = savedScriptsOverride ?? (isClient ? loadSavedScripts() : []);
  const editorRef = useRef<MonacoTypes.editor.IStandaloneCodeEditor | null>(
    null
  );
  const monacoRef = useRef<Monaco | null>(null);
  const decorationsRef =
    useRef<MonacoTypes.editor.IEditorDecorationsCollection | null>(null);
  const actionFooterRef = useRef<HTMLDivElement | null>(null);

  const isMonacoReady = skipLocalMonacoBootstrap || localMonacoReady;
  const isPhaseLocked = phase === "GAME_OVER";
  const effectiveReadOnly = readOnly || isPhaseLocked;
  const submitDisabled =
    !canSubmit ||
    submitting ||
    phase === "LOBBY" ||
    phase === "EXECUTING" ||
    phase === "GAME_OVER";

  const actionRef = useRef({
    submitDisabled,
    onSubmitPlan,
    onValidate,
  });
  useEffect(() => {
    actionRef.current = { submitDisabled, onSubmitPlan, onValidate };
  }, [submitDisabled, onSubmitPlan, onValidate]);

  const currentExecutingLineRef = useRef<number | null>(currentExecutingLine);
  useEffect(() => {
    currentExecutingLineRef.current = currentExecutingLine;
  }, [currentExecutingLine]);

  const builtInMatch = HEXSCRIPT_PRESETS.find((preset) => preset.script === value);
  const savedMatch = savedScripts.find((item) => item.script === value);
  const selectedPresetId = builtInMatch
    ? builtInMatch.id
    : savedMatch
      ? `saved:${savedMatch.id}`
      : "";

  const submitLabel =
    submitLabelOverride ?? getSubmitButtonLabel(phase, revCost, isDirty, submitting);
  const lockNote = getSubmissionLockNote(phase, canSubmit);

  useEffect(() => {
    if (skipLocalMonacoBootstrap) {
      return;
    }

    let cancelled = false;

    async function bootstrapMonaco() {
      try {
        const monacoModule = await import(
          "monaco-editor/esm/vs/editor/editor.api"
        );
        if (cancelled) {
          return;
        }
        loader.config({ monaco: monacoModule as unknown as Monaco });
        registerHexScriptLanguage(monacoModule as unknown as typeof MonacoTypes);
        setLocalMonacoReady(true);
      } catch (err) {
        if (cancelled) {
          return;
        }
        setBootstrapError(
          err instanceof Error
            ? err.message
            : "Failed to initialize local Monaco editor"
        );
      }
    }

    void bootstrapMonaco();

    return () => {
      cancelled = true;
    };
  }, [skipLocalMonacoBootstrap]);

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco) {
      return;
    }
    const model = editor.getModel();
    if (!model) {
      return;
    }
    monaco.editor.setModelMarkers(
      model,
      HEXSCRIPT_LANGUAGE_ID,
      toMonacoMarkers(diagnostics, model)
    );
  }, [diagnostics]);

  useEffect(() => {
    applyExecutingLineDecorations(
      editorRef.current,
      decorationsRef,
      currentExecutingLine,
      !isDirty
    );
  }, [currentExecutingLine, isDirty]);

  useEffect(() => {
    return () => {
      decorationsRef.current?.clear();
      decorationsRef.current = null;
      const editor = editorRef.current;
      const monaco = monacoRef.current;
      const model = editor?.getModel();
      if (monaco && model && !model.isDisposed?.()) {
        monaco.editor.setModelMarkers(model, HEXSCRIPT_LANGUAGE_ID, []);
      }
      editorRef.current = null;
      monacoRef.current = null;
    };
  }, []);

  const handleBeforeMount = (monaco: Monaco) => {
    registerHexScriptLanguage(monaco as unknown as typeof MonacoTypes);
  };

  const handleMount: OnMount = (editor, monaco) => {
    editorRef.current = editor as unknown as MonacoTypes.editor.IStandaloneCodeEditor;
    monacoRef.current = monaco;
    registerHexScriptLanguage(monaco as unknown as typeof MonacoTypes);

    const model = editor.getModel();
    if (model) {
      monaco.editor.setModelMarkers(
        model,
        HEXSCRIPT_LANGUAGE_ID,
        toMonacoMarkers(diagnostics, model)
      );
    }

    if (
      typeof editor.addCommand === "function" &&
      monaco.KeyMod &&
      monaco.KeyCode
    ) {
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
        if (!actionRef.current.submitDisabled) {
          actionRef.current.onSubmitPlan();
        } else {
          actionRef.current.onValidate();
        }
      });

      const exitEditorFocus = () => {
        const footer = actionFooterRef.current;
        const firstFocusable = footer?.querySelector<HTMLElement>(
          "button:not([disabled]), [tabindex]:not([tabindex='-1'])"
        );
        if (firstFocusable) {
          firstFocusable.focus();
        } else if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      };

      if (monaco.KeyMod.Shift !== undefined && monaco.KeyCode.Escape !== undefined) {
        editor.addCommand(
          monaco.KeyMod.Shift | monaco.KeyCode.Escape,
          exitEditorFocus
        );
      }
      if (monaco.KeyCode.Escape !== undefined) {
        editor.addCommand(
          monaco.KeyCode.Escape,
          exitEditorFocus,
          "!suggestWidgetVisible && !findWidgetVisible && !parameterHintsVisible"
        );
      }
    }

    applyExecutingLineDecorations(
      editorRef.current,
      decorationsRef,
      currentExecutingLineRef.current,
      !isDirty
    );
  };

  const handlePresetChange = (presetId: string) => {
    if (presetId.startsWith("saved:")) {
      const savedId = presetId.slice("saved:".length);
      const saved = savedScripts.find((item) => item.id === savedId);
      if (saved) {
        (onApplyPreset ?? onChange)(saved.script);
      }
      return;
    }
    const preset = HEXSCRIPT_PRESETS.find((item) => item.id === presetId);
    if (!preset) {
      return;
    }
    const apply = onApplyPreset ?? onChange;
    apply(preset.script);
  };

  const handleSaveCustomScript = () => {
    if (!saveScriptName.trim()) {
      return;
    }
    const updated = saveCustomScript(saveScriptName, value);
    setSavedScriptsOverride(updated);
    setSaveScriptName("");
    setShowSaveBar(false);
  };

  const handleDeleteSavedScript = () => {
    if (!savedMatch) {
      return;
    }
    setSavedScriptsOverride(deleteCustomScript(savedMatch.id));
  };

  const handleInsertSnippet = (snippet: string) => {
    if (effectiveReadOnly) {
      return;
    }
    const editor = editorRef.current;
    if (
      editor &&
      typeof editor.executeEdits === "function" &&
      typeof editor.getSelection === "function"
    ) {
      const selection = editor.getSelection();
      if (selection) {
        editor.executeEdits("hexscript-snippet", [
          { range: selection, text: snippet, forceMoveMarkers: true },
        ]);
        editor.focus?.();
        return;
      }
    }
    const prefix = value.trim().length === 0 ? "" : value.endsWith("\n") ? "" : "\n";
    onChange(`${value}${prefix}${snippet}`);
  };

  const handleDiagnosticJump = (diagnostic: SyntaxDiagnostic) => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }
    const model = editor.getModel();
    const lineCount = model
      ? Math.max(1, model.getLineCount())
      : Math.max(1, diagnostic.line);
    const rawLine = Number.isFinite(diagnostic.line)
      ? Math.trunc(diagnostic.line)
      : 1;
    const lineNumber = Math.min(Math.max(1, rawLine), lineCount);

    const maxCol = model
      ? Math.max(1, model.getLineMaxColumn(lineNumber))
      : Math.max(1, diagnostic.column);
    const rawCol = Number.isFinite(diagnostic.column)
      ? Math.trunc(diagnostic.column)
      : 1;
    const column = Math.min(Math.max(1, rawCol), maxCol);

    editor.setPosition({ lineNumber, column });
    editor.revealLineInCenter(lineNumber);
    editor.focus();
  };

  return (
    <Card className="border-border bg-card/90" data-testid="hexscript-editor-card">
      <CardHeader className="space-y-3 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Code2 className="h-4 w-4 text-primary" />
            <CardTitle className="text-sm">Construction Plan IDE</CardTitle>
            {isDirty ? (
              <Badge variant="secondary" className="text-[11px]">
                Modified
              </Badge>
            ) : (
              <Badge variant="outline" className="text-[11px]">
                Synced
              </Badge>
            )}
            {phase === "INIT_PLANNING" &&
              isDirty &&
              value === DEFAULT_STARTER_SCRIPT && (
                <Badge
                  variant="outline"
                  className="border-primary/40 bg-primary/10 text-[11px] text-primary"
                >
                  Starter loaded — ready to submit or customize
                </Badge>
              )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="hexscript-preset-select" className="sr-only">
              Load HexScript Preset
            </label>
            <select
              id="hexscript-preset-select"
              aria-label="Load HexScript Preset"
              value={selectedPresetId}
              disabled={effectiveReadOnly}
              onChange={(event) => handlePresetChange(event.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
              <option value="">Load preset...</option>
              {HEXSCRIPT_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name}
                </option>
              ))}
              {savedScripts.map((saved) => (
                <option key={saved.id} value={`saved:${saved.id}`}>
                  ★ {saved.name}
                </option>
              ))}
            </select>

            {savedMatch && !effectiveReadOnly && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-8 w-8"
                aria-label="Delete saved script"
                title="Delete saved script"
                onClick={handleDeleteSavedScript}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={showSaveBar}
              onClick={() => setShowSaveBar((prev) => !prev)}
            >
              <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
              Save Script
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={showCheatSheet}
              onClick={() => setShowCheatSheet((prev) => !prev)}
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              Reference
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-pressed={expanded}
              aria-label={expanded ? "Collapse editor" : "Expand editor"}
              onClick={() => setExpanded((prev) => !prev)}
            >
              {expanded ? (
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {expanded ? "Collapse" : "Expand"}
            </Button>
          </div>
        </div>

        {showSaveBar && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSaveCustomScript();
            }}
            className="flex flex-wrap items-center gap-2 rounded-md border border-border/80 bg-background/70 p-2"
          >
            <Input
              aria-label="Saved script name"
              value={saveScriptName}
              onChange={(e) => setSaveScriptName(e.target.value)}
              placeholder="Name your script (max 48 chars)"
              maxLength={48}
              className="h-8 flex-1 text-xs"
            />
            <Button
              type="submit"
              size="sm"
              disabled={!saveScriptName.trim()}
            >
              Save
            </Button>
          </form>
        )}

        {showCheatSheet && (
          <HexScriptCheatSheet
            readOnly={effectiveReadOnly}
            onInsertSnippet={handleInsertSnippet}
          />
        )}

        {autoPlay && isDirty && onPauseAutoPlay && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200"
            data-testid="autoplay-revise-banner"
          >
            <span>
              Auto-Play is active — turns will auto-run without pausing to revise.
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onPauseAutoPlay}
              className="h-7 border-amber-500/40 bg-background/60 text-xs text-amber-100 hover:bg-amber-500/20"
            >
              Pause Auto-Play to Revise
            </Button>
          </div>
        )}

        {lockNote && (
          <p
            className="rounded-md border border-border/80 bg-background/70 px-3 py-1.5 text-xs text-muted-foreground"
            data-testid="editor-lock-note"
          >
            {lockNote}
          </p>
        )}
      </CardHeader>

      <CardContent className="space-y-3 pt-0">
        <div className="overflow-hidden rounded-lg border border-border bg-background">
          {bootstrapError ? (
            <div
              className="flex h-[340px] flex-col items-center justify-center gap-2 px-4 text-center text-xs text-destructive"
              role="alert"
            >
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              <p>Unable to load local code editor: {bootstrapError}</p>
            </div>
          ) : !isMonacoReady ? (
            <div
              className="flex h-[340px] items-center justify-center gap-2 text-xs text-muted-foreground"
              role="status"
              data-testid="editor-loading"
            >
              <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
              Initializing HexScript IDE...
            </div>
          ) : (
            <Editor
              height={expanded ? "65dvh" : "340px"}
              language={HEXSCRIPT_LANGUAGE_ID}
              theme={HEXSCRIPT_THEME_ID}
              value={value}
              onChange={(nextValue) => onChange(nextValue ?? "")}
              beforeMount={handleBeforeMount}
              onMount={handleMount}
              loading={
                <div
                  role="status"
                  className="flex h-[340px] items-center justify-center gap-2 text-xs text-muted-foreground"
                >
                  <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
                  Loading HexScript editor...
                </div>
              }
              options={{
                readOnly: effectiveReadOnly,
                accessibilitySupport: "auto",
                fontFamily: "var(--font-mono)",
                glyphMargin: true,
                minimap: { enabled: false },
                fontSize: 13,
                lineNumbers: "on",
                scrollBeyondLastLine: false,
                automaticLayout: true,
                tabSize: 2,
                insertSpaces: true,
                wordWrap: "on",
                padding: { top: 12, bottom: 12 },
              }}
            />
          )}
        </div>

        <div
          ref={actionFooterRef}
          data-testid="editor-action-footer"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-background/60 px-3 py-2"
        >
          <span className="text-[11px] text-muted-foreground">
            <kbd className="rounded border border-border bg-card px-1 py-0.5 font-mono text-[10px]">
              Ctrl+M
            </kbd>{" "}
            Tab focus ·{" "}
            <kbd className="rounded border border-border bg-card px-1 py-0.5 font-mono text-[10px]">
              Shift+Esc
            </kbd>{" "}
            Exit editor
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {onSimulate && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onSimulate}
                disabled={effectiveReadOnly || phase === "LOBBY" || phase === "EXECUTING"}
              >
                <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                Simulate
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onValidate}
              disabled={validating}
            >
              {validating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {validating ? "Checking..." : "Check Syntax"}
            </Button>

            {!hideSubmitButton && (
              <Button
                type="button"
                variant={phase === "REVISION" && !isDirty ? "outline" : "default"}
                size="sm"
                onClick={onSubmitPlan}
                disabled={submitDisabled}
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                {submitLabel}
              </Button>
            )}
          </div>
        </div>

        {recentScriptError && (
          <div
            role="alert"
            data-testid="editor-recent-script-error"
            className="flex items-start gap-2 rounded-lg border border-destructive/50 bg-destructive/15 px-3 py-2 text-xs text-destructive-foreground"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />
            <span className="font-mono">{recentScriptError}</span>
          </div>
        )}

        {(myVariables !== undefined ||
          viewerTelemetry !== undefined ||
          (currentExecutingLine !== null && currentExecutingLine > 0)) && (
          <div
            data-testid="variable-watch-panel"
            className="space-y-1.5 rounded-lg border border-border bg-background/70 p-2.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold text-foreground">
                <Cpu className="h-3.5 w-3.5 text-primary" />
                Live Script Watch
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {currentExecutingLine !== null && currentExecutingLine > 0 && (
                  <Badge
                    variant="default"
                    data-testid="executing-line-badge"
                    className="font-mono text-[11px]"
                  >
                    Executing Line {currentExecutingLine}
                  </Badge>
                )}
                {viewerTelemetry && (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    budget:{" "}
                    {viewerTelemetry.budget !== null
                      ? viewerTelemetry.budget.toLocaleString("en-US")
                      : "-"}
                    {viewerTelemetry.crewRow !== null &&
                    viewerTelemetry.crewCol !== null
                      ? ` · crew (${viewerTelemetry.crewRow}, ${viewerTelemetry.crewCol})`
                      : ""}
                    {(viewerTelemetry.crewDeposit ?? viewerTelemetry.centerDeposit) !== undefined &&
                    (viewerTelemetry.crewDeposit ?? viewerTelemetry.centerDeposit) !== null
                      ? ` · deposit ${viewerTelemetry.crewDeposit ?? viewerTelemetry.centerDeposit}`
                      : ""}
                    {viewerTelemetry.crewDeposit !== undefined &&
                    viewerTelemetry.centerDeposit !== undefined &&
                    viewerTelemetry.centerDeposit !== null
                      ? ` · center ${viewerTelemetry.centerDeposit}`
                      : ""}
                  </span>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {myVariables && Object.keys(myVariables).length > 0 ? (
                Object.entries(myVariables)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([varName, varValue]) => (
                    <Badge
                      key={varName}
                      variant="secondary"
                      className="font-mono text-[11px]"
                    >
                      {varName}: {varValue}
                    </Badge>
                  ))
              ) : (
                <span className="text-[11px] text-muted-foreground">
                  No script variables yet.
                </span>
              )}
            </div>
          </div>
        )}

        {simulationPreview && (
          <div
            data-testid="dry-run-preview-panel"
            className="space-y-2 rounded-lg border border-cyan-500/40 bg-cyan-950/20 p-2.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex items-center gap-1.5 font-semibold text-cyan-300">
                  <FlaskConical className="h-3.5 w-3.5" />
                  Dry-Run Preview
                </span>
                <Badge variant="outline" className="font-mono text-[10px]">
                  Turn {simulationPreview.simulatedTurn} ·{" "}
                  {simulationPreview.estimateMode === "INITIAL_TURN_1"
                    ? "Turn 1"
                    : simulationPreview.estimateMode === "CURRENT_REVISION_TURN"
                      ? "Revision"
                      : "Next Turn Est."}
                </Badge>
              </div>
              <div className="flex items-center gap-2">
                {onChangeRandomSeed && (
                  <label className="flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                    <span>Rand:</span>
                    <input
                      type="number"
                      min={0}
                      max={2147483647}
                      aria-label="Simulation random seed"
                      value={randomSeedValue}
                      onChange={(e) => {
                        const parsed = Number.parseInt(e.target.value, 10);
                        const clamped = Number.isFinite(parsed)
                          ? Math.max(0, Math.min(2_147_483_647, parsed))
                          : 0;
                        onChangeRandomSeed(clamped);
                      }}
                      className="h-8 w-16 rounded border border-input bg-background px-1.5 font-mono text-xs tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </label>
                )}
                {onViewSimOnBoard && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onViewSimOnBoard}
                    className="h-8 px-2.5 text-xs lg:hidden"
                  >
                    View Path on Board
                  </Button>
                )}
                {onClearSimulation && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={onClearSimulation}
                    className="h-8 px-2.5 text-xs"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Clear Preview
                  </Button>
                )}
              </div>
            </div>

            {simulationPreview.revCostInsufficient ? (
              <p className="text-amber-300">
                Insufficient budget to cover revision cost before simulating.
              </p>
            ) : simulationPreview.runtimeError ? (
              <p className="font-mono text-rose-300">
                Runtime Error: {simulationPreview.runtimeError}
              </p>
            ) : !simulationPreview.valid ? (
              <p className="text-rose-300">
                Fix {simulationPreview.diagnostics.length} syntax issue(s) to simulate.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-muted-foreground">
                  <span>
                    Budget:{" "}
                    <strong className="text-foreground">
                      {simulationPreview.startBudget.toLocaleString("en-US")} →{" "}
                      {simulationPreview.endBudget.toLocaleString("en-US")}
                    </strong>
                  </span>
                  <span>
                    Final:{" "}
                    <strong className="text-foreground">
                      ({simulationPreview.finalCoord.row},{" "}
                      {simulationPreview.finalCoord.col})
                    </strong>
                  </span>
                  {simulationPreview.revCostDeducted > 0 && (
                    <span className="text-amber-300">
                      Rev fee: -{simulationPreview.revCostDeducted}
                    </span>
                  )}
                  <span>
                    {simulationPreview.steps.length}{" "}
                    {simulationPreview.steps.length === 1 ? "step" : "steps"}
                  </span>
                  {simulationPreview.steps.some(
                    (s) => s.outcome === "UNCONFIRMED_FOG"
                  ) && (
                    <Badge
                      variant="outline"
                      className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-300"
                    >
                      Unconfirmed (Fog)
                    </Badge>
                  )}
                </div>
                {simulationPreview.stepLimitReached && (
                  <p
                    data-testid="sim-step-limit-warning"
                    className="text-[11px] text-amber-300"
                  >
                    Step limit reached — simulation stopped early.
                  </p>
                )}
                {simulationPreview.steps.length > 0 ? (
                  <ul className="max-h-36 space-y-1 overflow-y-auto">
                    {simulationPreview.steps.map((step) => (
                      <li key={`preview-step-${step.index}`}>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectSimStep?.(step);
                            handleDiagnosticJump({
                              line: step.line,
                              column: 1,
                              message: step.note,
                            });
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left font-mono text-[11px] transition-colors hover:bg-cyan-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="truncate text-foreground">
                            #{step.index} {step.note}
                          </span>
                          <span className="shrink-0 text-muted-foreground">
                            L{step.line} · {step.budgetAfter}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    No actions executed in this turn.
                  </p>
                )}
              </>
            )}
          </div>
        )}

        <div
          className="rounded-lg border border-border bg-background/70 p-2.5"
          data-testid="diagnostics-panel"
        >
          {diagnostics.length === 0 ? (
            <div className="flex items-center gap-2 text-xs text-emerald-400">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <Badge
                variant="outline"
                className="border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
              >
                No syntax issues
              </Badge>
            </div>
          ) : (
            <div className="space-y-1.5">
              {(() => {
                const errorCount = diagnostics.filter((d) => d.severity !== "warning").length;
                const warningCount = diagnostics.length - errorCount;
                return (
                  <div
                    className={cn(
                      "flex items-center gap-2 text-xs font-medium",
                      errorCount > 0 ? "text-destructive" : "text-amber-300"
                    )}
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>
                      {errorCount > 0 && (
                        <>
                          {errorCount} {errorCount === 1 ? "syntax issue" : "syntax issues"}
                        </>
                      )}
                      {errorCount > 0 && warningCount > 0 && " · "}
                      {warningCount > 0 && (
                        <>
                          {warningCount} {warningCount === 1 ? "warning" : "warnings"}
                        </>
                      )}
                    </span>
                  </div>
                );
              })()}
              <ul className="max-h-32 space-y-1 overflow-y-auto">
                {diagnostics.map((diagnostic, index) => {
                  const isWarning = diagnostic.severity === "warning";
                  return (
                    <li key={`${diagnostic.line}:${diagnostic.column}:${index}`}>
                      <button
                        type="button"
                        onClick={() => handleDiagnosticJump(diagnostic)}
                        className={cn(
                          "flex w-full items-start gap-2 rounded px-2 py-1 text-left font-mono text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          isWarning
                            ? "text-amber-200 hover:bg-amber-500/15"
                            : "text-rose-300 hover:bg-destructive/15"
                        )}
                      >
                        <span
                          className={cn(
                            "shrink-0 font-semibold",
                            isWarning ? "text-amber-400" : "text-rose-400"
                          )}
                        >
                          {isWarning ? "Warn" : "Line"} {diagnostic.line}:{diagnostic.column}
                        </span>
                        <span className="text-muted-foreground">—</span>
                        <span className="text-foreground">{diagnostic.message}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
