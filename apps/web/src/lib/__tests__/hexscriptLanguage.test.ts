import type * as Monaco from "monaco-editor";
import { describe, expect, it, vi } from "vitest";
import {
  HEXSCRIPT_ACTIONS,
  HEXSCRIPT_BUILTIN_VARS,
  HEXSCRIPT_COMPLETION_ITEMS,
  HEXSCRIPT_DIRECTIONS,
  HEXSCRIPT_FUNCTIONS,
  HEXSCRIPT_KEYWORDS,
  HEXSCRIPT_LANGUAGE_ID,
  HEXSCRIPT_MONARCH_TOKENS,
  HEXSCRIPT_THEME_ID,
  registerHexScriptLanguage,
  toMonacoMarkers,
} from "@/lib/hexscriptLanguage";

function createMockMonaco() {
  const register = vi.fn();
  const setLanguageConfiguration = vi.fn();
  const setMonarchTokensProvider = vi.fn();
  const defineTheme = vi.fn();
  const registerCompletionItemProvider = vi.fn();

  const monaco = {
    languages: {
      register,
      setLanguageConfiguration,
      setMonarchTokensProvider,
      registerCompletionItemProvider,
      CompletionItemKind: {
        Keyword: 17,
        Function: 1,
        EnumMember: 16,
        Variable: 4,
      },
    },
    editor: {
      defineTheme,
    },
  } as unknown as typeof Monaco;

  return {
    monaco,
    spies: {
      register,
      setLanguageConfiguration,
      setMonarchTokensProvider,
      defineTheme,
      registerCompletionItemProvider,
    },
  };
}

describe("hexscriptLanguage", () => {
  it("matches PlanTokenizer keywords/actions/directions and IdentifierExpr built-in variables", () => {
    expect(HEXSCRIPT_LANGUAGE_ID).toBe("hexscript");
    expect(HEXSCRIPT_THEME_ID).toBe("hexscript-dark");

    expect(HEXSCRIPT_KEYWORDS).toEqual([
      "if",
      "then",
      "else",
      "while",
      "opponent",
      "nearby",
      "canmove",
    ]);
    expect(HEXSCRIPT_FUNCTIONS).toEqual(["min", "max", "abs"]);
    expect(HEXSCRIPT_ACTIONS).toEqual([
      "done",
      "relocate",
      "move",
      "invest",
      "collect",
      "shoot",
      "log",
    ]);
    expect(HEXSCRIPT_DIRECTIONS).toEqual([
      "up",
      "upright",
      "downright",
      "down",
      "downleft",
      "upleft",
    ]);
    expect(HEXSCRIPT_BUILTIN_VARS).toEqual([
      "rows",
      "cols",
      "currow",
      "curcol",
      "budget",
      "deposit",
      "int",
      "maxdeposit",
      "random",
      "turn",
      "centerrow",
      "centercol",
      "terrain",
      "owner",
      "centerdeposit",
      "ownedcount",
    ]);
  });

  it("defines Monarch tokenizer rules and completion docs covering all tokens", () => {
    const rootRules = HEXSCRIPT_MONARCH_TOKENS.tokenizer.root;
    const rulePatterns = rootRules.map((entry) =>
      Array.isArray(entry) ? String(entry[0]) : ""
    );

    expect(rulePatterns).toContain("/#.*$/");
    expect(rulePatterns).toContain("/[a-zA-Z][a-zA-Z0-9_]*/");
    expect(rulePatterns).toContain("/\\d+/");
    expect(rulePatterns).toContain("/==|!=|<=|>=|&&|\\|\\||[+\\-*/%^=!<>]/");
    expect(HEXSCRIPT_MONARCH_TOKENS.operators).toEqual([
      "+",
      "-",
      "*",
      "/",
      "%",
      "^",
      "=",
      "==",
      "!=",
      "<",
      "<=",
      ">",
      ">=",
      "&&",
      "||",
      "!",
    ]);

    const completionLabels = new Set(
      HEXSCRIPT_COMPLETION_ITEMS.map((item) => item.label)
    );
    for (const token of [
      ...HEXSCRIPT_KEYWORDS,
      ...HEXSCRIPT_FUNCTIONS,
      ...HEXSCRIPT_ACTIONS,
      ...HEXSCRIPT_DIRECTIONS,
      ...HEXSCRIPT_BUILTIN_VARS,
    ]) {
      expect(completionLabels.has(token)).toBe(true);
    }

    const currowItem = HEXSCRIPT_COMPLETION_ITEMS.find(
      (item) => item.label === "currow"
    );
    const nearbyItem = HEXSCRIPT_COMPLETION_ITEMS.find(
      (item) => item.label === "nearby"
    );
    const opponentItem = HEXSCRIPT_COMPLETION_ITEMS.find(
      (item) => item.label === "opponent"
    );

    expect(currowItem?.documentation).toMatch(/0-based/i);
    expect(nearbyItem?.documentation).toMatch(/100 \* distance/i);
    expect(opponentItem?.documentation).toMatch(/10 \* distance/i);
  });

  it("registers HexScript language idempotently per Monaco instance via WeakSet", () => {
    const first = createMockMonaco();
    const second = createMockMonaco();

    registerHexScriptLanguage(first.monaco);
    registerHexScriptLanguage(first.monaco);

    expect(first.spies.register).toHaveBeenCalledTimes(1);
    expect(first.spies.register).toHaveBeenCalledWith({ id: "hexscript" });
    expect(first.spies.setLanguageConfiguration).toHaveBeenCalledTimes(1);
    expect(first.spies.setMonarchTokensProvider).toHaveBeenCalledTimes(1);
    expect(first.spies.defineTheme).toHaveBeenCalledTimes(1);
    expect(first.spies.defineTheme).toHaveBeenCalledWith(
      "hexscript-dark",
      expect.objectContaining({ base: "vs-dark" })
    );
    expect(first.spies.registerCompletionItemProvider).toHaveBeenCalledTimes(1);

    // Verify completion provider resolves word range & suggestions cleanly
    const provider =
      first.spies.registerCompletionItemProvider.mock.calls[0]?.[1];
    const result = provider.provideCompletionItems(
      {
        getWordUntilPosition: () => ({ startColumn: 3, endColumn: 6 }),
      },
      { lineNumber: 4, column: 6 }
    );
    expect(result.suggestions.length).toBe(HEXSCRIPT_COMPLETION_ITEMS.length);
    expect(result.suggestions[0]?.range).toEqual({
      startLineNumber: 4,
      endLineNumber: 4,
      startColumn: 3,
      endColumn: 6,
    });

    // Separate Monaco instance gets registered independently once
    registerHexScriptLanguage(second.monaco);
    registerHexScriptLanguage(second.monaco);
    expect(second.spies.register).toHaveBeenCalledTimes(1);
  });

  it("clamps diagnostics cleanly in toMonacoMarkers", () => {
    const model = {
      getLineCount: () => 5,
      getLineMaxColumn: (line: number) => (line === 1 ? 12 : 8),
    };

    const markers = toMonacoMarkers(
      [
        { line: -3, column: 0, message: "Negative line & zero column" },
        { line: 99, column: 50, message: "Overflow line & column" },
        { line: 1, column: 4, message: "Exact token error" },
      ],
      model
    );

    expect(markers).toEqual([
      {
        severity: 8,
        message: "Negative line & zero column",
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: 1,
        endColumn: 2,
        source: "hexscript",
      },
      {
        severity: 8,
        message: "Overflow line & column",
        startLineNumber: 5,
        startColumn: 8,
        endLineNumber: 5,
        endColumn: 8,
        source: "hexscript",
      },
      {
        severity: 8,
        message: "Exact token error",
        startLineNumber: 1,
        startColumn: 4,
        endLineNumber: 1,
        endColumn: 5,
        source: "hexscript",
      },
    ]);
  });

  it("registers hover docs and context-aware direction completions", () => {
    let hoverProvider: { provideHover: (m: unknown, p: unknown) => { contents: Array<{ value: string }> } | null } | null = null;
    let completionProvider: { provideCompletionItems: (m: unknown, p: unknown) => { suggestions: Array<{ label: string }> } } | null = null;

    const fakeMonaco = {
      languages: {
        CompletionItemKind: { Keyword: 17, Function: 1, EnumMember: 16, Variable: 4, Snippet: 27 },
        CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
        register: vi.fn(),
        setLanguageConfiguration: vi.fn(),
        setMonarchTokensProvider: vi.fn(),
        registerCompletionItemProvider: vi.fn((_id, provider) => {
          completionProvider = provider;
        }),
        registerHoverProvider: vi.fn((_id, provider) => {
          hoverProvider = provider;
        }),
      },
      editor: { defineTheme: vi.fn() },
    };

    registerHexScriptLanguage(fakeMonaco as never);

    expect(hoverProvider).not.toBeNull();
    const hover = hoverProvider!.provideHover(
      {
        getWordAtPosition: () => ({ word: "relocate", startColumn: 1, endColumn: 9 }),
      },
      { lineNumber: 1, column: 3 }
    );
    expect(hover?.contents[0]?.value).toMatch(/5 \* distance \+ 10|relocate/i);

    expect(completionProvider).not.toBeNull();
    const result = completionProvider!.provideCompletionItems(
      {
        getWordUntilPosition: () => ({ word: "", startColumn: 6, endColumn: 6 }),
        getLineContent: () => "move ",
        getValue: () => "myVar = 1\nmove ",
      },
      { lineNumber: 2, column: 6 }
    );
    expect(result.suggestions[0]?.label).toBe("up");
    expect(result.suggestions.some((s) => s.label === "myVar")).toBe(true);
  });
});
