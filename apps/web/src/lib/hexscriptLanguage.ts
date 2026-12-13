import type * as Monaco from "monaco-editor";
import type { SyntaxDiagnostic } from "@/types/hexscript";

export const HEXSCRIPT_LANGUAGE_ID = "hexscript";
export const HEXSCRIPT_THEME_ID = "hexscript-dark";

export const HEXSCRIPT_FUNCTIONS = ["min", "max", "abs"] as const;

export const HEXSCRIPT_ACTIONS = [
  "done",
  "relocate",
  "move",
  "invest",
  "collect",
  "shoot",
  "log",
] as const;

export const HEXSCRIPT_DIRECTIONS = [
  "up",
  "upright",
  "downright",
  "down",
  "downleft",
  "upleft",
] as const;

export const HEXSCRIPT_BUILTIN_VARS = [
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
] as const;

export const HEXSCRIPT_LANGUAGE_CONFIGURATION: Monaco.languages.LanguageConfiguration =
  {
    comments: {
      lineComment: "#",
    },
    brackets: [
      ["{", "}"],
      ["(", ")"],
    ],
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "(", close: ")" },
    ],
    surroundingPairs: [
      { open: "{", close: "}" },
      { open: "(", close: ")" },
    ],
  };

export const HEXSCRIPT_MONARCH_TOKENS: Monaco.languages.IMonarchLanguage = {
  defaultToken: "",
  keywords: ["if", "then", "else", "while"],
  radarQueries: ["opponent", "nearby", "canmove"],
  functions: [...HEXSCRIPT_FUNCTIONS],
  actions: [...HEXSCRIPT_ACTIONS],
  directions: [...HEXSCRIPT_DIRECTIONS],
  builtinVariables: [...HEXSCRIPT_BUILTIN_VARS],
  operators: [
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
  ],
  symbols: /[+\-*/%^=!<>&|]+/,
  tokenizer: {
    root: [
      [/#.*$/, "comment"],
      [
        /[a-zA-Z][a-zA-Z0-9_]*/,
        {
          cases: {
            "@keywords": "keyword",
            "@actions": "keyword.action",
            "@radarQueries": "keyword.radar",
            "@functions": "keyword",
            "@directions": "constant.direction",
            "@builtinVariables": "variable.predefined",
            "@default": "identifier",
          },
        },
      ],
      [/[ \t\r\n]+/, "white"],
      [/[{}()]/, "@brackets"],
      [/,/, "delimiter"],
      [/\d+/, "number"],
      [/==|!=|<=|>=|&&|\|\||[+\-*/%^=!<>]/, "operator"],
    ],
  },
};

export const HEXSCRIPT_THEME_DATA: Monaco.editor.IStandaloneThemeData = {
  base: "vs-dark",
  inherit: true,
  rules: [
    { token: "comment", foreground: "8b9bb4", fontStyle: "italic" },
    { token: "keyword", foreground: "2dd4bf", fontStyle: "bold" },
    { token: "keyword.action", foreground: "34d399", fontStyle: "bold" },
    { token: "keyword.radar", foreground: "38bdf8", fontStyle: "bold" },
    { token: "constant.direction", foreground: "fbbf24" },
    { token: "variable.predefined", foreground: "c084fc" },
    { token: "number", foreground: "f59e0b" },
    { token: "operator", foreground: "94a3b8" },
    { token: "identifier", foreground: "e2e8f0" },
  ],
  colors: {
    "editor.background": "#070a0f",
    "editor.foreground": "#f4f6fb",
    "editor.lineHighlightBackground": "#151b24",
    "editorLineNumber.foreground": "#7c8fa8",
    "editorLineNumber.activeForeground": "#2dd4bf",
    "editorCursor.foreground": "#2dd4bf",
    "editor.selectionBackground": "#134e4a99",
    "editorGutter.background": "#070a0f",
  },
};

export type HexScriptCompletionKind =
  | "Keyword"
  | "Function"
  | "EnumMember"
  | "Variable";

export interface HexScriptCompletionDescriptor {
  label: string;
  kind: HexScriptCompletionKind;
  insertText: string;
  detail: string;
  documentation: string;
}

export const HEXSCRIPT_COMPLETION_ITEMS: readonly HexScriptCompletionDescriptor[] =
  [
    // Control & radar keywords
    {
      label: "if",
      kind: "Keyword",
      insertText: "if ",
      detail: "Conditional branch",
      documentation:
        "Evaluates condition (> 0 is truthy): if (Expr) then Statement else Statement.",
    },
    {
      label: "then",
      kind: "Keyword",
      insertText: "then ",
      detail: "If truthy branch",
      documentation: "Executed when the if condition evaluates to > 0.",
    },
    {
      label: "else",
      kind: "Keyword",
      insertText: "else ",
      detail: "If falsy branch",
      documentation: "Executed when the if condition evaluates to <= 0.",
    },
    {
      label: "while",
      kind: "Keyword",
      insertText: "while ",
      detail: "Loop statement",
      documentation:
        "Repeats Statement while condition evaluates to > 0: while (Expr) Statement.",
    },
    {
      label: "opponent",
      kind: "Keyword",
      insertText: "opponent",
      detail: "Radar: nearest opponent",
      documentation:
        "Scans all 6 hex rays for the closest opponent region and returns 10 * distance + dirCode (1..6 for up..upleft), or 0 if none.",
    },
    {
      label: "nearby",
      kind: "Keyword",
      insertText: "nearby ",
      detail: "Radar: nearby <dir>",
      documentation:
        "Inspects the nearest opponent region along <dir>, returning 100 * distance + floor(log10(max(1, deposit))), or 0 if clear.",
    },
    {
      label: "canmove",
      kind: "Keyword",
      insertText: "canmove ",
      detail: "Sensor: canmove <dir>",
      documentation:
        "Returns 1 if the adjacent hex in <dir> is in-bounds, not an OBSTACLE, and not owned by an opponent; otherwise 0.",
    },

    // Math functions
    {
      label: "min",
      kind: "Function",
      insertText: "min(",
      detail: "Math: min(a, b)",
      documentation: "Returns the smaller of two integer expressions.",
    },
    {
      label: "max",
      kind: "Function",
      insertText: "max(",
      detail: "Math: max(a, b)",
      documentation: "Returns the larger of two integer expressions.",
    },
    {
      label: "abs",
      kind: "Function",
      insertText: "abs(",
      detail: "Math: abs(a)",
      documentation: "Returns the absolute value of an integer expression.",
    },

    // Actions
    {
      label: "done",
      kind: "Function",
      insertText: "done",
      detail: "Action (cost: 0)",
      documentation: "Ends execution of your Construction Plan for this turn.",
    },
    {
      label: "relocate",
      kind: "Function",
      insertText: "relocate",
      detail: "Action (cost: 5 * dist + 10)",
      documentation:
        "Relocates your City Center to the City Crew's current owned hex; fails and ends the turn if unowned or unaffordable.",
    },
    {
      label: "move",
      kind: "Function",
      insertText: "move ",
      detail: "Action: move <dir> (cost: 1)",
      documentation:
        "Moves the City Crew one hex in <dir>; blocked by board boundaries, OBSTACLE terrain, or opponent-owned tiles.",
    },
    {
      label: "invest",
      kind: "Function",
      insertText: "invest ",
      detail: "Action: invest <expr> (cost: 1 + amount)",
      documentation:
        "Deposits <expr> from budget into the current neutral or owned tile, claiming neutral tiles up to maxdeposit.",
    },
    {
      label: "collect",
      kind: "Function",
      insertText: "collect ",
      detail: "Action: collect <expr> (cost: 1)",
      documentation:
        "Withdraws <expr> from the current owned tile into budget; draining your City Center to 0 defeats you.",
    },
    {
      label: "shoot",
      kind: "Function",
      insertText: "shoot ",
      detail: "Action: shoot <dir> <expr> or shoot(<dirExpr>, <expr>) (cost: 1 + power)",
      documentation:
        "Fires at the adjacent hex in <dir> with power <expr>, reducing enemy deposit or destroying an enemy City Center.",
    },
    {
      label: "log",
      kind: "Function",
      insertText: "log ",
      detail: "Debug: log <expr> (0 cost, max 10/turn)",
      documentation:
        "Logs an integer value to your Action Feed for debugging (private from opponents during play; visible to opted-in spectators and post-game observers).",
    },

    // Directions
    {
      label: "up",
      kind: "EnumMember",
      insertText: "up",
      detail: "Direction #1 (North)",
      documentation: "Adjacent hex directly North (opponent % 10 == 1).",
    },
    {
      label: "upright",
      kind: "EnumMember",
      insertText: "upright",
      detail: "Direction #2 (North-East)",
      documentation: "Adjacent hex North-East (opponent % 10 == 2).",
    },
    {
      label: "downright",
      kind: "EnumMember",
      insertText: "downright",
      detail: "Direction #3 (South-East)",
      documentation: "Adjacent hex South-East (opponent % 10 == 3).",
    },
    {
      label: "down",
      kind: "EnumMember",
      insertText: "down",
      detail: "Direction #4 (South)",
      documentation: "Adjacent hex directly South (opponent % 10 == 4).",
    },
    {
      label: "downleft",
      kind: "EnumMember",
      insertText: "downleft",
      detail: "Direction #5 (South-West)",
      documentation: "Adjacent hex South-West (opponent % 10 == 5).",
    },
    {
      label: "upleft",
      kind: "EnumMember",
      insertText: "upleft",
      detail: "Direction #6 (North-West)",
      documentation: "Adjacent hex North-West (opponent % 10 == 6).",
    },

    // Read-only built-in variables
    {
      label: "rows",
      kind: "Variable",
      insertText: "rows",
      detail: "Built-in read-only",
      documentation: "Configured board height in rows (4..30).",
    },
    {
      label: "cols",
      kind: "Variable",
      insertText: "cols",
      detail: "Built-in read-only",
      documentation: "Configured board width in columns (4..30).",
    },
    {
      label: "currow",
      kind: "Variable",
      insertText: "currow",
      detail: "Built-in read-only (0-based)",
      documentation:
        "Current 0-based row coordinate of your City Crew (0 to rows - 1).",
    },
    {
      label: "curcol",
      kind: "Variable",
      insertText: "curcol",
      detail: "Built-in read-only (0-based)",
      documentation:
        "Current 0-based column coordinate of your City Crew (0 to cols - 1).",
    },
    {
      label: "budget",
      kind: "Variable",
      insertText: "budget",
      detail: "Built-in read-only",
      documentation: "Your remaining spendable budget for this match.",
    },
    {
      label: "deposit",
      kind: "Variable",
      insertText: "deposit",
      detail: "Built-in read-only",
      documentation: "Deposit amount on the hex your City Crew currently occupies.",
    },
    {
      label: "int",
      kind: "Variable",
      insertText: "int",
      detail: "Built-in read-only",
      documentation:
        "Integer-truncated effective interest rate (%) on your City Crew's current hex this turn (doubled on GOLD_VEIN).",
    },
    {
      label: "maxdeposit",
      kind: "Variable",
      insertText: "maxdeposit",
      detail: "Built-in read-only",
      documentation: "Maximum deposit capacity allowed on any single hex.",
    },
    {
      label: "random",
      kind: "Variable",
      insertText: "random",
      detail: "Built-in read-only",
      documentation: "Non-negative pseudo-random integer evaluated per read.",
    },
    {
      label: "turn",
      kind: "Variable",
      insertText: "turn",
      detail: "Built-in read-only",
      documentation: "Current 1-based match round number (0 before match start).",
    },
    {
      label: "centerrow",
      kind: "Variable",
      insertText: "centerrow",
      detail: "Built-in read-only (0-based)",
      documentation: "0-based row coordinate of your City Center.",
    },
    {
      label: "centercol",
      kind: "Variable",
      insertText: "centercol",
      detail: "Built-in read-only (0-based)",
      documentation: "0-based column coordinate of your City Center.",
    },
    {
      label: "terrain",
      kind: "Variable",
      insertText: "terrain",
      detail: "Built-in read-only (v2)",
      documentation: "Terrain code at current crew tile: 0=NORMAL, 1=GOLD_VEIN, 2=OBSTACLE, 3=FORTRESS, 4=WATCHTOWER, 5=RUIN.",
    },
    {
      label: "owner",
      kind: "Variable",
      insertText: "owner",
      detail: "Built-in read-only (v2)",
      documentation: "Owner code at current crew tile: 0=unowned, 1=you, 2=enemy.",
    },
    {
      label: "centerdeposit",
      kind: "Variable",
      insertText: "centerdeposit",
      detail: "Built-in read-only (v2)",
      documentation: "Current deposit (HP) of your own City Center.",
    },
    {
      label: "ownedcount",
      kind: "Variable",
      insertText: "ownedcount",
      detail: "Built-in read-only (v2)",
      documentation: "Total number of tiles you currently own.",
    },
  ];

const COMPLETION_KIND_FALLBACK: Record<HexScriptCompletionKind, number> = {
  Keyword: 17,
  Function: 1,
  EnumMember: 16,
  Variable: 4,
};

const registeredMonacoInstances = new WeakSet<object>();

function resolveCompletionKind(
  monaco: typeof Monaco,
  kind: HexScriptCompletionKind
): Monaco.languages.CompletionItemKind {
  return (
    monaco.languages.CompletionItemKind?.[kind] ??
    (COMPLETION_KIND_FALLBACK[kind] as Monaco.languages.CompletionItemKind)
  );
}

/**
 * Idempotently registers the HexScript language, Monarch tokenizer, theme,
 * and completion provider on the given Monaco instance.
 */
export function registerHexScriptLanguage(monaco: typeof Monaco): void {
  if (registeredMonacoInstances.has(monaco)) {
    return;
  }
  registeredMonacoInstances.add(monaco);

  monaco.languages.register({ id: HEXSCRIPT_LANGUAGE_ID });
  monaco.languages.setLanguageConfiguration(
    HEXSCRIPT_LANGUAGE_ID,
    HEXSCRIPT_LANGUAGE_CONFIGURATION
  );
  monaco.languages.setMonarchTokensProvider(
    HEXSCRIPT_LANGUAGE_ID,
    HEXSCRIPT_MONARCH_TOKENS
  );
  monaco.editor.defineTheme(HEXSCRIPT_THEME_ID, HEXSCRIPT_THEME_DATA);

  const hoverDocs = new Map<string, { detail: string; documentation: string }>();
  for (const item of HEXSCRIPT_COMPLETION_ITEMS) {
    hoverDocs.set(item.label, {
      detail: item.detail,
      documentation: item.documentation,
    });
  }

  monaco.languages.registerHoverProvider?.(HEXSCRIPT_LANGUAGE_ID, {
    provideHover(model, position) {
      const word = model.getWordAtPosition(position);
      if (!word) {
        return null;
      }
      const doc = hoverDocs.get(word.word);
      if (!doc) {
        return null;
      }
      return {
        contents: [
          { value: `**\`${word.word}\`** — *${doc.detail}*` },
          { value: doc.documentation },
        ],
      };
    },
  });

  monaco.languages.registerCompletionItemProvider(HEXSCRIPT_LANGUAGE_ID, {
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range: Monaco.IRange = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      const linePrefix =
        typeof model.getLineContent === "function"
          ? model.getLineContent(position.lineNumber).slice(0, word.startColumn - 1)
          : "";
      const expectsDirection = /\b(move|shoot|nearby|canmove)\s+$/i.test(linePrefix);
      const directionSet = new Set<string>(HEXSCRIPT_DIRECTIONS);

      const snippetRule =
        monaco.languages.CompletionItemInsertTextRule?.InsertAsSnippet;

      const suggestions: Monaco.languages.CompletionItem[] =
        HEXSCRIPT_COMPLETION_ITEMS.map((item) => {
          const isDir = directionSet.has(item.label);
          let insertText = item.insertText;
          let insertTextRules: Monaco.languages.CompletionItemInsertTextRule | undefined;
          if (snippetRule !== undefined) {
            if (item.label === "if") {
              insertText = "if (${1:cond}) then {\n\t$0\n}";
              insertTextRules = snippetRule;
            } else if (item.label === "while") {
              insertText = "while (${1:cond}) {\n\t$0\n}";
              insertTextRules = snippetRule;
            }
          }
          return {
            label: item.label,
            kind: resolveCompletionKind(monaco, item.kind),
            insertText,
            insertTextRules,
            sortText: expectsDirection
              ? isDir
                ? `0_${HEXSCRIPT_DIRECTIONS.indexOf(item.label as (typeof HEXSCRIPT_DIRECTIONS)[number])}_${item.label}`
                : `2_${item.label}`
              : `1_${item.label}`,
            detail: item.detail,
            documentation: item.documentation,
            range,
          };
        });

      const fullSource = typeof model.getValue === "function" ? model.getValue() : "";
      const seenLabels = new Set(HEXSCRIPT_COMPLETION_ITEMS.map((i) => i.label));
      for (const varName of extractAssignedVariables(fullSource)) {
        if (!seenLabels.has(varName)) {
          seenLabels.add(varName);
          suggestions.push({
            label: varName,
            kind: resolveCompletionKind(monaco, "Variable"),
            insertText: varName,
            sortText: expectsDirection ? `2_${varName}` : `1_${varName}`,
            detail: "Script variable",
            documentation: "User-defined variable in this script.",
            range,
          });
        }
      }

      if (expectsDirection) {
        suggestions.sort((a, b) =>
          String(a.sortText ?? "").localeCompare(String(b.sortText ?? ""))
        );
      }

      return { suggestions };
    },
  });
}

export function extractAssignedVariables(source: string): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const assignRegex = /\b([a-zA-Z][a-zA-Z0-9_]*)\s*=(?!=)/g;
  for (const rawLine of source.split(/\r?\n/)) {
    const codeOnly = rawLine.replace(/#.*$/, "");
    let match: RegExpExecArray | null;
    while ((match = assignRegex.exec(codeOnly)) !== null) {
      const varName = match[1];
      if (!seen.has(varName)) {
        seen.add(varName);
        result.push(varName);
      }
    }
  }
  return result;
}

const MARKER_SEVERITY_WARNING = 4 as Monaco.MarkerSeverity;
const MARKER_SEVERITY_ERROR = 8 as Monaco.MarkerSeverity;

/**
 * Maps backend {@link SyntaxDiagnostic} items into clamped Monaco editor markers.
 */
export function toMonacoMarkers(
  diagnostics: readonly SyntaxDiagnostic[],
  model: Pick<Monaco.editor.ITextModel, "getLineCount" | "getLineMaxColumn"> & {
    getWordAtPosition?: Monaco.editor.ITextModel["getWordAtPosition"];
  }
): Monaco.editor.IMarkerData[] {
  const lineCount = Math.max(1, model.getLineCount());

  return diagnostics.map((diagnostic) => {
    const rawLine = Number.isFinite(diagnostic.line)
      ? Math.trunc(diagnostic.line)
      : 1;
    const startLineNumber = Math.min(Math.max(1, rawLine), lineCount);

    const maxCol = Math.max(1, model.getLineMaxColumn(startLineNumber));
    const rawCol = Number.isFinite(diagnostic.column)
      ? Math.trunc(diagnostic.column)
      : 1;
    const startColumn = Math.min(Math.max(1, rawCol), maxCol);
    const defaultEnd = startColumn < maxCol ? startColumn + 1 : maxCol;
    let resolvedEndColumn = defaultEnd;
    if (
      typeof diagnostic.endColumn === "number" &&
      Number.isFinite(diagnostic.endColumn)
    ) {
      resolvedEndColumn = Math.min(
        maxCol,
        Math.max(defaultEnd, Math.trunc(diagnostic.endColumn))
      );
    } else if (typeof model.getWordAtPosition === "function") {
      const word = model.getWordAtPosition({
        lineNumber: startLineNumber,
        column: startColumn,
      });
      if (word && word.startColumn === startColumn && word.endColumn > startColumn) {
        resolvedEndColumn = Math.min(maxCol, word.endColumn);
      }
    }

    return {
      severity:
        diagnostic.severity === "warning"
          ? MARKER_SEVERITY_WARNING
          : MARKER_SEVERITY_ERROR,
      message: diagnostic.message,
      startLineNumber,
      startColumn,
      endLineNumber: startLineNumber,
      endColumn: resolvedEndColumn,
      source: HEXSCRIPT_LANGUAGE_ID,
    };
  });
}
