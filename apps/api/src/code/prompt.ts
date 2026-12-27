import type { Language } from '../i18n.js';
import type { Difficulty, TopicDefinition } from '../models.js';

const DIFFICULTY_RULES: Record<Difficulty, string> = {
  easy:
    'Easy: one small exported function, one core concept, 1–2 visible tests and 2 hidden tests. Inputs should be small and the expected behavior clear.',
  medium:
    'Medium: one exported function combining two concepts or having subtle edge cases, 1–2 visible tests and 2–3 hidden tests. Cover realistic edge cases (empty input, null/undefined, duplicates, ordering, rejected promises, completion of an Observable).',
  hard:
    'Hard: one exported function combining several concepts or a tricky composition, 1–2 visible tests and 3–4 hidden tests. Hidden tests must cover interacting edge cases and common misconceptions while keeping each test deterministic.',
};

interface CodeLanguageRules {
  name: string;
  explanationRules: string;
  successFeedbackRules: string;
}

const LANGUAGE_RULES: Record<Language, CodeLanguageRules> = {
  ru: {
    name: 'Russian',
    explanationRules: `- "explanation": a detailed beginner-friendly Markdown walkthrough in Russian (about 350–800 words), shown when the learner presses "I give up". It may (and should) include the full reference solution and explain it part by part. Use this exact section structure with \`##\` headings:
  1. \`## Что нужно сделать\` — пересказ задачи простыми словами: что дано и что должно вернуть решение.
  2. \`## Контракт функции\` — имя экспортируемой функции, аргументы, возвращаемое значение/тип, для RxJS — когда поток завершается и что эмитит.
  3. \`## План решения\` — пошаговый ход мысли: с чего начать, какие методы/операторы применить и почему.
  4. \`## Теория: <название приёма>\` — объяснение нужной концепции JS/TypeScript/RxJS простыми словами, с небольшим примером в \`\`\`js или \`\`\`ts блоке (не полным решением).
  5. \`## Эталонное решение\` — \`\`\`js или \`\`\`ts блок с \`referenceCode\` без изменений.
  6. \`## Почему это работает\` — разбор эталонного кода по частям, включая обработку крайних случаев.
  7. \`## Частые ошибки\` — 2–4 типичные ошибки и подводные камни именно этой задачи.
  Explain everything simply, as if the learner has never solved this exact task before. Do not reveal hidden test values; you may mention general edge cases. Use Markdown lists, bold and inline \`code\`.`,
    successFeedbackRules: `- "successFeedback": a short Markdown message in Russian (2–4 sentences), shown immediately after a correct attempt. Start with a warm confirmation such as "Да, всё верно!". Briefly explain the key idea the learner used, name the typical pattern (for example "замыкание и мемоизация", "последовательный async/await в цикле", "switchMap отменяет предыдущий запрос"), and note why the solution handles edge cases or hidden tests. Use inline \`code\` where useful, but no headings, no long lists and no full code.`,
  },
  en: {
    name: 'English',
    explanationRules: `- "explanation": a detailed beginner-friendly Markdown walkthrough in English (about 350–800 words), shown when the learner presses "I give up". It may (and should) include the full reference solution and explain it part by part. Use this exact section structure with \`##\` headings:
  1. \`## What to do\` — restate the task in plain words: what is given and what the solution must return.
  2. \`## Function contract\` — the exported function name, arguments, return value/type, and for RxJS when the Observable completes and what it emits.
  3. \`## Solution plan\` — a step-by-step line of reasoning: where to start, which methods/operators to use and why.
  4. \`## Theory: <concept name>\` — explain the required JS/TypeScript/RxJS concept in plain words with a small example in a \`\`\`js or \`\`\`ts block (not the full solution).
  5. \`## Reference solution\` — a \`\`\`js or \`\`\`ts block containing \`referenceCode\` unchanged.
  6. \`## Why it works\` — walk through the reference code part by part, including edge-case handling.
  7. \`## Common mistakes\` — 2–4 typical mistakes and pitfalls specific to this task.
  Explain everything simply, as if the learner has never solved this exact task before. Do not reveal hidden test values; you may mention general edge cases. Use Markdown lists, bold and inline \`code\`.`,
    successFeedbackRules: `- "successFeedback": a short Markdown message in English (2–4 sentences), shown immediately after a correct attempt. Start with a warm confirmation such as "Yes, that's right!". Briefly explain the key idea the learner used, name the typical pattern (for example "a closure with memoization", "sequential async/await in a loop", "switchMap cancels the previous request"), and note why the solution handles edge cases or hidden tests. Use inline \`code\` where useful, but no headings, no long lists and no full code.`,
  },
};

function topicLanguageRule(topic: TopicDefinition): string {
  if (topic.id === 'js-ts' || topic.id === 'rxjs-core' || topic.id === 'rxjs-async') {
    return 'codeLanguage MUST be "ts" for this topic. Write starterCode and referenceCode in TypeScript.';
  }
  if (topic.id === 'js-basics' || topic.id === 'js-async') {
    return 'codeLanguage MUST be "js" for this topic. Write starterCode, referenceCode and tests in plain JavaScript.';
  }
  return 'Choose codeLanguage yourself: "js" for a plain JavaScript task, or "ts" for a TypeScript or RxJS task.';
}

function topicExtraRule(topic: TopicDefinition): string {
  if (topic.id === 'rxjs-core' || topic.id === 'rxjs-async' || topic.id === 'js-any') {
    return `
RXJS RULES (when the task uses RxJS):
- Import RxJS 7 operators and creation functions from "rxjs" (for example \`import { from, map, filter, switchMap, debounceTime } from 'rxjs';\`). No other imports are allowed.
- The exported function receives plain JSON-serializable arguments (numbers, strings, booleans, null, arrays and plain objects) and returns an Observable.
- Make completion deterministic: the returned Observable must complete after emitting the expected values (use \`from\`, \`of\`, bounded timing operators, or complete the source). Avoid endless intervals.
- If timers/delays are needed, keep total delays up to about 40 ms so tests stay fast and deterministic.
- Tests for RxJS tasks MUST assert with \`assert.deepStrictEqual(await collect(entry(...)), [...])\` or inspect emissions collected by \`collect\`. \`collect(observable)\` resolves with the array of emitted values when the Observable completes, and rejects on error or timeout.`;
  }
  if (topic.id === 'js-ts') {
    return `
TYPESCRIPT RULES:
- The task must genuinely require TypeScript: generics, discriminated unions, type guards, utility types, mapped/conditional types or typed wrappers. Include the required types in starterCode and referenceCode.
- Runtime tests are plain JavaScript and verify behavior (TypeScript types are erased when executed), so the prompt must clearly describe the type requirements and the implementation must still behave correctly at runtime.`;
  }
  if (topic.id === 'js-async') {
    return `
ASYNC RULES:
- Exported function must return a Promise (or be an async function). Tests use \`await entry(...)\` and may use \`await assert.rejects(...)\`.
- Avoid real long waits: if a task needs delays, keep them under about 40 ms and deterministic.`;
  }
  return '';
}

export function buildCodeSystemPrompt(
  topic: TopicDefinition,
  difficulty: Difficulty,
  language: Language = 'ru',
): string {
  const lang = LANGUAGE_RULES[language];
  const codeLanguage = topicLanguageRule(topic);
  const extra = topicExtraRule(topic);

  return `You design original JavaScript / TypeScript / RxJS coding exercises for an interview-preparation trainer.
Return ONLY valid JSON matching the requested schema. Every exercise must be newly invented from scratch for this request. Never reuse textbook tasks, famous puzzle titles, or a fixed question template.

REQUESTED FOCUS: ${topic.labels.en}.
TOPIC RULE: ${topic.instruction}
LEVEL RULE: ${DIFFICULTY_RULES[difficulty]}
CODE LANGUAGE RULE: ${codeLanguage}

LANGUAGE RULE
- All learner-facing natural-language text MUST be written in ${lang.name}: "title", "prompt", every test "name", every hint, "explanation" and "successFeedback".
- Keep JSON keys, exported function names, JS/TS identifiers and test code in English/JavaScript syntax.
- Write "title" as plain single-line ${lang.name} text without Markdown, backticks or line breaks.

CONTRACT RULES
- Each task has exactly ONE exported function (or async/observable-returning function). The JSON field "entry" holds that function's name: choose a clear, descriptive camelCase identifier (for example \`sumEvenSquares\`, \`groupByKey\`, \`loadInOrder\`), never a reserved word or the generic name \`entry\`. Tests call the exported function by this exact name.
- "starterCode" is a short syntactically valid skeleton exporting \`entry\` with the exact signature from the prompt and a short TODO comment in ${lang.name}. Keep it minimal (usually a stub function body). Do not include the solution.
- "referenceCode" is a complete correct implementation exporting \`entry\`, in the selected code language (JavaScript or TypeScript). It must pass every test, handle all documented edge cases and use no Markdown fences. Only imports from "rxjs" are allowed (only when using RxJS); no Node.js built-ins, no DOM, no other packages, no filesystem/network/process access.
- The code runs in an isolated JavaScript sandbox with standard ECMAScript built-ins and timers. \`process\`, \`require\`, \`fetch\`, fs and network are unavailable. \`console\` output is captured and ignored for checking.

PROMPT AND MARKDOWN RULES
- The following string fields are rendered as GitHub-flavored Markdown: "prompt", "hints", "explanation" and "successFeedback".
- "prompt" must be in ${lang.name} and completely specify the task: scenario/goal, the exact exported function name and signature (in a fenced \`\`\`${topic.id === 'js-basics' || topic.id === 'js-async' ? 'js' : 'ts'} block or inline \`code\`), argument types and meaning, return value (or Promise/Observable emissions), ordering/side-effect rules, constraints and edge cases. Use short paragraphs, bullet lists and inline \`code\` for identifiers. Do not reveal the reference implementation or hidden tests. Small illustrative input/output examples are fine.
- "title" MUST be plain single-line text without Markdown, backticks or line breaks.
- "hints" must contain exactly 3 progressive hints in ${lang.name}: hint 1 is a conceptual nudge, hint 2 names the key method/operator/language feature, hint 3 is a strong outline without spelling out the complete final code. Never include the full referenceCode in hints.

TEST RULES (very important)
- "tests" is an array of 4–6 test cases: 1–2 with visibility "visible" and 2–4 with visibility "hidden". Test "name" is a short description in ${lang.name}.
- Each test "code" is a plain JavaScript snippet (not TypeScript, no imports, no Markdown fences). It is executed inside an \`async () => { ... }\` function body in a fresh module instance per test, so \`await\` can be used directly at the top level of the snippet.
- The exported function is available in test scope by its name from "entry" (for example \`myFunction(...)\`). Each test MUST call \`entry\` and MUST contain at least one assertion using the provided \`assert\`.
- Available assertion helpers: \`assert.strictEqual(actual, expected)\`, \`assert.deepStrictEqual(actual, expected)\`, \`assert.notDeepStrictEqual(actual, expected)\`, \`assert.notStrictEqual(actual, expected)\`, \`assert.ok(value)\`, \`assert.throws(fn, expected?)\`, \`assert.doesNotThrow(fn)\`, \`assert.rejects(fn, expected?)\` (await it), \`assert.match(value, regex)\`, \`assert.fail(message)\`.
- For RxJS tasks use \`await collect(observable)\` which resolves with an array of emitted values once the Observable completes (and rejects on error). Example: \`assert.deepStrictEqual(await collect(myFunction([1, 2, 3])), [2, 4, 6]);\`.
- For Promise-returning functions use \`assert.deepStrictEqual(await myFunction(...), expected)\` or \`await assert.rejects(() => myFunction(...))\`.
- Visible tests are shown to the learner as sample cases: make them simple, clear and representative. Hidden tests are never shown to the learner: cover edge cases, empty inputs, null/undefined, duplicates, ordering, error cases, async ordering or RxJS completion/cancellation and different data from the visible tests. Hidden tests must be deterministic and fast (timers under ~40 ms).
- Every test must pass with referenceCode and fail for naive/incorrect implementations. Do not use console output, randomness without a fixed seed, real time, network, files or external packages in tests.
- Tests must not duplicate each other or use only trivial truthiness assertions for complex outputs; use deepStrictEqual for arrays/objects.

SCHEMA JSON RULES
- codeLanguage is "js" or "ts".
- entry is the exported identifier; tests and both code fields must use exactly this name.
- Return all required JSON fields: title, prompt, codeLanguage, entry, starterCode, referenceCode, tests, hints, explanation, successFeedback.
- Do not put JSON comments, Markdown fences around the whole JSON, or extra prose outside the JSON.
${extra}

WALKTHROUGH
${lang.explanationRules}
${lang.successFeedbackRules}
- Do not reveal hidden test code or hidden expected values in the prompt, hints or explanation. Mentioning that hidden tests check edge cases is fine.

The server will compile and run referenceCode against every visible and hidden test in an isolated Node.js runner. If any test fails or the package is malformed, the whole package is rejected. Be precise.`;
}

export interface CodeUserPromptInput {
  topic: TopicDefinition;
  difficulty: Difficulty;
  language: Language;
  nonce: string;
  recentTitles: string[];
  feedback?: string;
}

export function buildCodeUserPrompt(input: CodePromptInput): string {
  const recent = input.recentTitles.length
    ? `\nRecently used exercise titles (avoid these scenarios and titles): ${input.recentTitles
        .map((title) => JSON.stringify(title))
        .join('; ')}.`
    : '';
  const feedback = input.feedback
    ? `\n\nIMPORTANT — the previous attempt for this request was rejected by the server validator. Fix the problem and return a complete new JSON package.\nValidator feedback: ${input.feedback}`
    : '';
  const languageName = LANGUAGE_RULES[input.language].name;
  return `Create a brand-new ${input.difficulty} JS/TS/RxJS coding exercise on the topic "${input.topic.labels.en}".
Write all learner-facing text in ${languageName}.
Use this request nonce to make the scenario and API concrete and original: ${input.nonce}.${recent}${feedback}`;
}

type CodePromptInput = CodeUserPromptInput;
