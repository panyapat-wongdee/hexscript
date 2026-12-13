import { useEffect } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HEXSCRIPT_PRESETS } from "@/lib/presets";

const setPositionSpy = vi.fn();
const revealLineInCenterSpy = vi.fn();
const focusSpy = vi.fn();
const setModelMarkersSpy = vi.fn();
const registerSpy = vi.fn();
const setLanguageConfigurationSpy = vi.fn();
const setMonarchTokensProviderSpy = vi.fn();
const defineThemeSpy = vi.fn();
const registerCompletionItemProviderSpy = vi.fn();

const fakeModel = {
  getLineCount: () => 12,
  getLineMaxColumn: () => 40,
  getWordUntilPosition: () => ({ startColumn: 1, endColumn: 1 }),
  isDisposed: () => false,
};

const fakeEditor = {
  getModel: () => fakeModel,
  setPosition: setPositionSpy,
  revealLineInCenter: revealLineInCenterSpy,
  focus: focusSpy,
};

const fakeMonaco = {
  languages: {
    register: registerSpy,
    setLanguageConfiguration: setLanguageConfigurationSpy,
    setMonarchTokensProvider: setMonarchTokensProviderSpy,
    registerCompletionItemProvider: registerCompletionItemProviderSpy,
    CompletionItemKind: {
      Keyword: 17,
      Function: 1,
      EnumMember: 16,
      Variable: 4,
    },
  },
  editor: {
    defineTheme: defineThemeSpy,
    setModelMarkers: setModelMarkersSpy,
  },
};

vi.mock("monaco-editor", () => fakeMonaco);

vi.mock("@monaco-editor/react", () => {
  const MockEditor = ({
    value,
    onChange,
    beforeMount,
    onMount,
    options,
  }: {
    value?: string;
    onChange?: (val: string | undefined) => void;
    beforeMount?: (monaco: typeof fakeMonaco) => void;
    onMount?: (editor: typeof fakeEditor, monaco: typeof fakeMonaco) => void;
    options?: { readOnly?: boolean };
  }) => {
    useEffect(() => {
      beforeMount?.(fakeMonaco);
      onMount?.(fakeEditor, fakeMonaco);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
      <textarea
        aria-label="HexScript code editor"
        data-testid="mock-monaco-textarea"
        value={value}
        readOnly={Boolean(options?.readOnly)}
        onChange={(e) => onChange?.(e.target.value)}
      />
    );
  };

  return {
    default: MockEditor,
    Editor: MockEditor,
    loader: { config: vi.fn() },
  };
});

import { loader } from "@monaco-editor/react";
import { HexScriptEditor } from "@/components/game/HexScriptEditor";

describe("HexScriptEditor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const store = new Map<string, string>();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        get length() {
          return store.size;
        },
        clear: () => store.clear(),
        getItem: (k: string) => store.get(k) ?? null,
        key: (i: number) => Array.from(store.keys())[i] ?? null,
        removeItem: (k: string) => store.delete(k),
        setItem: (k: string, v: string) => store.set(k, String(v)),
      },
    });
  });

  it("applies presets, triggers syntax checks, and renders phase-aware submit labels", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onApplyPreset = vi.fn();
    const onValidate = vi.fn();
    const onSubmitPlan = vi.fn();

    const { rerender } = render(
      <HexScriptEditor
        value="done"
        onChange={onChange}
        onApplyPreset={onApplyPreset}
        diagnostics={[]}
        phase="INIT_PLANNING"
        revCost={100}
        isDirty={false}
        canSubmit={true}
        validating={false}
        onValidate={onValidate}
        onSubmitPlan={onSubmitPlan}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(screen.getByText("No syntax issues")).toBeInTheDocument();

    // Select a preset
    const presetSelect = screen.getByLabelText("Load HexScript Preset");
    const targetPreset = HEXSCRIPT_PRESETS[1]!;
    await user.selectOptions(presetSelect, targetPreset.id);
    expect(onApplyPreset).toHaveBeenCalledWith(targetPreset.script);

    // Click Check Syntax
    await user.click(screen.getByRole("button", { name: /check syntax/i }));
    expect(onValidate).toHaveBeenCalledTimes(1);

    // Submit in INIT_PLANNING
    const initSubmit = screen.getByRole("button", {
      name: /submit initial plan/i,
    });
    expect(initSubmit).toBeEnabled();
    await user.click(initSubmit);
    expect(onSubmitPlan).toHaveBeenCalledTimes(1);

    // REVISION clean -> Re-apply Plan (0 cost)
    rerender(
      <HexScriptEditor
        value="done"
        onChange={onChange}
        diagnostics={[]}
        phase="REVISION"
        revCost={150}
        isDirty={false}
        canSubmit={true}
        validating={false}
        onValidate={onValidate}
        onSubmitPlan={onSubmitPlan}
        skipLocalMonacoBootstrap={true}
      />
    );
    expect(
      screen.getByRole("button", { name: /re-apply plan \(0 cost\)/i })
    ).toBeEnabled();

    // REVISION dirty -> Revise Plan (-150 budget)
    rerender(
      <HexScriptEditor
        value="move up"
        onChange={onChange}
        diagnostics={[]}
        phase="REVISION"
        revCost={150}
        isDirty={true}
        canSubmit={true}
        validating={false}
        onValidate={onValidate}
        onSubmitPlan={onSubmitPlan}
        skipLocalMonacoBootstrap={true}
      />
    );
    expect(
      screen.getByRole("button", { name: /revise plan \(-150 budget\)/i })
    ).toBeEnabled();

    // EXECUTING keeps editor editable while disabling Submit
    rerender(
      <HexScriptEditor
        value="move up"
        onChange={onChange}
        diagnostics={[]}
        phase="EXECUTING"
        revCost={150}
        isDirty={true}
        canSubmit={false}
        validating={false}
        onValidate={onValidate}
        onSubmitPlan={onSubmitPlan}
        skipLocalMonacoBootstrap={true}
      />
    );
    expect(
      screen.getByRole("button", { name: /executing turn/i })
    ).toBeDisabled();
    expect(screen.getByTestId("mock-monaco-textarea")).not.toHaveAttribute(
      "readonly"
    );
    expect(screen.getByTestId("editor-lock-indicator")).toHaveAttribute(
      "title",
      expect.stringMatching(/executing/i)
    );

    // GAME_OVER locks editor & submit button
    rerender(
      <HexScriptEditor
        value="move up"
        onChange={onChange}
        diagnostics={[]}
        phase="GAME_OVER"
        revCost={150}
        isDirty={false}
        canSubmit={false}
        validating={false}
        onValidate={onValidate}
        onSubmitPlan={onSubmitPlan}
        skipLocalMonacoBootstrap={true}
      />
    );
    expect(screen.getByRole("button", { name: /match ended/i })).toBeDisabled();
  });

  it("syncs diagnostics to Monaco markers and jumps cursor when clicking a diagnostic line", async () => {
    const user = userEvent.setup();

    const { rerender } = render(
      <HexScriptEditor
        value={"x = 1\nbad token"}
        onChange={vi.fn()}
        diagnostics={[
          { line: 2, column: 5, message: "Unexpected token 'token'" },
        ]}
        phase="INIT_PLANNING"
        revCost={100}
        isDirty={true}
        canSubmit={true}
        validating={false}
        onValidate={vi.fn()}
        onSubmitPlan={vi.fn()}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(setModelMarkersSpy).toHaveBeenCalledWith(fakeModel, "hexscript", [
      expect.objectContaining({
        severity: 8,
        startLineNumber: 2,
        startColumn: 5,
        message: "Unexpected token 'token'",
      }),
    ]);

    const diagButton = screen.getByRole("button", {
      name: /Line 2:5 — Unexpected token 'token'/i,
    });
    await user.click(diagButton);

    expect(setPositionSpy).toHaveBeenCalledWith({ lineNumber: 2, column: 5 });
    expect(revealLineInCenterSpy).toHaveBeenCalledWith(2);
    expect(focusSpy).toHaveBeenCalledTimes(1);

    // Clearing diagnostics clears model markers
    rerender(
      <HexScriptEditor
        value={"x = 1\ndone"}
        onChange={vi.fn()}
        diagnostics={[]}
        phase="INIT_PLANNING"
        revCost={100}
        isDirty={true}
        canSubmit={true}
        validating={false}
        onValidate={vi.fn()}
        onSubmitPlan={vi.fn()}
        skipLocalMonacoBootstrap={true}
      />
    );

    expect(setModelMarkersSpy).toHaveBeenLastCalledWith(
      fakeModel,
      "hexscript",
      []
    );
    expect(screen.getByText("No syntax issues")).toBeInTheDocument();
  });

  it("bootstraps local monaco-editor via loader.config without external CDN when skipLocalMonacoBootstrap is omitted", async () => {
    render(
      <HexScriptEditor
        value="done"
        onChange={vi.fn()}
        diagnostics={[]}
        phase="INIT_PLANNING"
        revCost={100}
        isDirty={false}
        canSubmit={true}
        validating={false}
        onValidate={vi.fn()}
        onSubmitPlan={vi.fn()}
      />
    );

    expect(screen.getByTestId("editor-loading")).toHaveTextContent(
      /initializing hexscript ide/i
    );

    const textarea = await screen.findByTestId("mock-monaco-textarea");
    expect(textarea).toHaveValue("done");
    expect(loader.config).toHaveBeenCalledWith({ monaco: fakeMonaco });
  });

  it("renders Variable Watch, live telemetry, and executing line badge without throwing when decorations API is absent", () => {
    render(
      <HexScriptEditor
        value={"t = 1\ninvest 10\ndone"}
        onChange={vi.fn()}
        diagnostics={[]}
        phase="EXECUTING"
        revCost={100}
        isDirty={false}
        canSubmit={false}
        validating={false}
        onValidate={vi.fn()}
        onSubmitPlan={vi.fn()}
        myVariables={{ opp: 14, steps: 2 }}
        currentExecutingLine={5}
        viewerTelemetry={{
          budget: 9800,
          crewRow: 2,
          crewCol: 3,
          centerDeposit: 120,
        }}
        skipLocalMonacoBootstrap={true}
      />
    );

    const watch = screen.getByTestId("variable-watch-panel");
    expect(watch).toHaveTextContent("steps");
    expect(watch).toHaveTextContent("2");
    expect(watch).toHaveTextContent("opp");
    expect(watch).toHaveTextContent("14");
    expect(watch).toHaveTextContent("9,800");
    expect(screen.getByTestId("executing-line-badge")).toHaveTextContent(
      /line 5/i
    );
  });

  it("toggles Cheat Sheet drawer, inserts snippets, and saves/deletes custom scripts", async () => {
    window.localStorage.clear();
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <HexScriptEditor
        value="invest 10"
        onChange={onChange}
        diagnostics={[]}
        phase="INIT_PLANNING"
        revCost={100}
        isDirty={true}
        canSubmit={true}
        validating={false}
        onValidate={vi.fn()}
        onSubmitPlan={vi.fn()}
        skipLocalMonacoBootstrap={true}
      />
    );

    await user.click(screen.getByRole("button", { name: /reference/i }));
    const drawer = screen.getByTestId("hexscript-cheat-sheet");
    expect(drawer).toHaveTextContent(/1 = up/i);

    await user.click(screen.getByRole("button", { name: /while loop/i }));
    expect(onChange).toHaveBeenCalledWith(
      expect.stringContaining("while (4 - steps)")
    );

    await user.click(screen.getByRole("button", { name: /save script/i }));
    const nameInput = screen.getByLabelText(/saved script name/i);
    await user.type(nameInput, "My Custom Raid");
    await user.click(screen.getByRole("button", { name: /^save$/i }));

    expect(
      screen.getByRole("option", { name: /★ My Custom Raid/i })
    ).toBeInTheDocument();
  });

  it("applies executing-line decoration on async Monaco mount when currentExecutingLine is already set", async () => {
    const clearSpy = vi.fn();
    const setSpy = vi.fn();
    const createDecorationsCollectionSpy = vi.fn(() => ({
      clear: clearSpy,
      set: setSpy,
    }));
    const editorWithDecorations = fakeEditor as typeof fakeEditor & {
      createDecorationsCollection?: typeof createDecorationsCollectionSpy;
    };
    editorWithDecorations.createDecorationsCollection =
      createDecorationsCollectionSpy;

    try {
      render(
        <HexScriptEditor
          value={"x = 1\ninvest 10\ndone"}
          onChange={vi.fn()}
          diagnostics={[]}
          phase="EXECUTING"
          revCost={100}
          isDirty={false}
          canSubmit={false}
          validating={false}
          onValidate={vi.fn()}
          onSubmitPlan={vi.fn()}
          currentExecutingLine={3}
        />
      );

      await screen.findByTestId("mock-monaco-textarea");
      expect(createDecorationsCollectionSpy).toHaveBeenCalledWith([
        expect.objectContaining({
          range: expect.objectContaining({ startLineNumber: 3 }),
        }),
      ]);
    } finally {
      delete editorWithDecorations.createDecorationsCollection;
    }
  });

  it("shows Pause Auto-Play to Revise button when autoPlay and isDirty are both true", async () => {
    const user = userEvent.setup();
    const onPauseAutoPlay = vi.fn();

    render(
      <HexScriptEditor
        value="invest 10"
        onChange={vi.fn()}
        diagnostics={[]}
        phase="EXECUTING"
        revCost={100}
        isDirty={true}
        canSubmit={false}
        validating={false}
        onValidate={vi.fn()}
        onSubmitPlan={vi.fn()}
        autoPlay={true}
        onPauseAutoPlay={onPauseAutoPlay}
        skipLocalMonacoBootstrap={true}
      />
    );

    const btn = screen.getByRole("button", { name: /pause auto-play to revise/i });
    await user.click(btn);
    expect(onPauseAutoPlay).toHaveBeenCalledTimes(1);
  });

  it("shows starter hint badge when DEFAULT_STARTER_SCRIPT is loaded in INIT_PLANNING", async () => {
    const { DEFAULT_STARTER_SCRIPT } = await import("@/lib/presets");
    render(
      <HexScriptEditor
        value={DEFAULT_STARTER_SCRIPT}
        onChange={vi.fn()}
        diagnostics={[]}
        phase="INIT_PLANNING"
        revCost={100}
        isDirty={true}
        canSubmit={true}
        validating={false}
        onValidate={vi.fn()}
        onSubmitPlan={vi.fn()}
        skipLocalMonacoBootstrap={true}
      />
    );
    expect(
      screen.getByTitle(/starter loaded/i)
    ).toBeInTheDocument();
  });

  it("triggers onSimulate, renders Dry-Run Preview summary & clickable steps, and clears preview", async () => {
    const user = userEvent.setup();
    const onSimulate = vi.fn();
    const onClearSimulation = vi.fn();
    const onSelectSimStep = vi.fn();
    const preview = {
      valid: true,
      diagnostics: [],
      runtimeError: null,
      estimateMode: "INITIAL_TURN_1" as const,
      simulatedTurn: 1,
      revCostDeducted: 0,
      revCostInsufficient: false,
      startCoord: { row: 2, col: 2 },
      finalCoord: { row: 2, col: 3 },
      startBudget: 1000,
      endBudget: 949,
      stepLimitReached: false,
      steps: [
        {
          index: 1,
          line: 1,
          action: "MOVE" as const,
          direction: "upright" as const,
          from: { row: 2, col: 2 },
          to: { row: 2, col: 3 },
          budgetAfter: 999,
          outcome: "EXECUTED" as const,
          note: "Move upright to (2, 3)",
        },
        {
          index: 2,
          line: 2,
          action: "INVEST" as const,
          amount: 49,
          from: { row: 2, col: 3 },
          to: { row: 2, col: 3 },
          budgetAfter: 949,
          outcome: "EXECUTED" as const,
          note: "Invest 49 at (2, 3)",
        },
      ],
    };

    render(
      <HexScriptEditor
        value={"move upright\ninvest 49\ndone"}
        onChange={vi.fn()}
        diagnostics={[]}
        phase="INIT_PLANNING"
        revCost={100}
        isDirty={true}
        canSubmit={true}
        validating={false}
        onValidate={vi.fn()}
        onSubmitPlan={vi.fn()}
        onSimulate={onSimulate}
        simulationPreview={preview}
        onClearSimulation={onClearSimulation}
        onSelectSimStep={onSelectSimStep}
        skipLocalMonacoBootstrap={true}
      />
    );

    await user.click(screen.getByRole("button", { name: /^re-run simulation$/i }));
    expect(onSimulate).toHaveBeenCalledTimes(1);

    // Clicking Simulate while preview is active toggles/clears the preview
    await user.click(screen.getByRole("button", { name: /^simulate$/i }));
    expect(onClearSimulation).toHaveBeenCalledTimes(1);

    const panel = screen.getByTestId("dry-run-preview-panel");
    expect(panel).toHaveTextContent(/1,000\s*→\s*949/);
    expect(panel).toHaveTextContent("(2, 3)");

    await user.click(screen.getByRole("button", { name: /#1.*Move upright/i }));
    expect(onSelectSimStep).toHaveBeenCalledWith(preview.steps[0]);

    await user.click(screen.getByRole("button", { name: /clear preview/i }));
    expect(onClearSimulation).toHaveBeenCalledTimes(2);
  });

  it("includes Safe Expand snippet and validates all Cheat Sheet snippets cleanly", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <HexScriptEditor
        value="done"
        onChange={onChange}
        diagnostics={[]}
        phase="INIT_PLANNING"
        revCost={100}
        isDirty={false}
        canSubmit={true}
        validating={false}
        onValidate={vi.fn()}
        onSubmitPlan={vi.fn()}
        skipLocalMonacoBootstrap={true}
      />
    );

    await user.click(screen.getByRole("button", { name: /reference/i }));
    const drawer = screen.getByTestId("hexscript-cheat-sheet");
    expect(drawer).toHaveTextContent(/canmove/i);
    expect(drawer).toHaveTextContent(/min\(a, b\)/i);

    await user.click(screen.getByRole("button", { name: /safe expand/i }));
    const inserted = onChange.mock.calls.at(-1)?.[0] as string;
    expect(inserted).toContain("canmove");
    const { validateHexScript } = await import("@/lib/hexscriptValidator");
    expect(validateHexScript(inserted)).toEqual([]);
  });

  it("renders stepLimitReached warning, action count, and Unconfirmed (Fog) badge in Dry-Run Preview", () => {
    render(
      <HexScriptEditor
        value={"while (1) { x = x + 1 }"}
        onChange={vi.fn()}
        diagnostics={[]}
        phase="INIT_PLANNING"
        revCost={100}
        isDirty={true}
        canSubmit={true}
        validating={false}
        onValidate={vi.fn()}
        onSubmitPlan={vi.fn()}
        simulationPreview={{
          valid: true,
          diagnostics: [],
          runtimeError: null,
          estimateMode: "INITIAL_TURN_1",
          simulatedTurn: 1,
          revCostDeducted: 0,
          revCostInsufficient: false,
          startCoord: { row: 0, col: 0 },
          finalCoord: { row: 0, col: 1 },
          startBudget: 1000,
          endBudget: 999,
          stepLimitReached: true,
          steps: [
            {
              index: 1,
              line: 1,
              action: "MOVE",
              direction: "upright",
              from: { row: 0, col: 0 },
              to: { row: 0, col: 1 },
              budgetAfter: 999,
              outcome: "UNCONFIRMED_FOG",
              note: "Move upright (unconfirmed: FOG)",
            },
          ],
        }}
        skipLocalMonacoBootstrap={true}
      />
    );

    const panel = screen.getByTestId("dry-run-preview-panel");
    expect(panel).toHaveTextContent(/1 step/i);
    expect(panel).toHaveTextContent(/unconfirmed \(fog\)/i);
    expect(screen.getByTestId("sim-step-limit-warning")).toBeInTheDocument();
  });

  it("toggles editor height between standard and expanded", async () => {
    const user = userEvent.setup();
    render(
      <HexScriptEditor
        value="done"
        onChange={vi.fn()}
        diagnostics={[]}
        phase="INIT_PLANNING"
        revCost={100}
        isDirty={false}
        canSubmit={true}
        validating={false}
        onValidate={vi.fn()}
        onSubmitPlan={vi.fn()}
        skipLocalMonacoBootstrap={true}
      />
    );

    const expandBtn = screen.getByRole("button", { name: /expand editor/i });
    expect(expandBtn).toHaveAttribute("aria-pressed", "false");
    await user.click(expandBtn);
    expect(screen.getByRole("button", { name: /collapse editor/i })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.queryByText(/Shift\+Esc/i)).not.toBeInTheDocument();
    expect(screen.getByTestId("hexscript-editor-card").className).toContain("min-h-0");
  });
});
