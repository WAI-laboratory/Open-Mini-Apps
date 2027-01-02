# Sequence Lab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build **Sequence Lab**, an offline mobile mini-app that cleans a DNA/RNA sequence and shows its reverse complement, RNA transcription, translation, and composition/Tm estimate.

**Architecture:** One DOM-free `sequence.js` module owns sequence parsing, nucleotide tables, translation, composition, and Tm math. `app.js` keeps one persistent textarea and four instant tabs; `strings.js` supplies all 11 locales and `miniapp.json` is localized the same way. No storage, network, or native bridge is used.

**Tech Stack:** Plain ES modules, existing `kit/` helpers (`createI18n`, `h`, `header`, `prefs`, `render`, `segments`, `copyText`, `toast`), Jest tests, repo CLI for build/publish.

**Spec:** `docs/superpowers/specs/2027-01-02-sequence-lab-design.md`

## Global Constraints

- App directory `apps/seq-lab/`, id `com.sobabear.seqlab`, slug `seq-lab`, version `1.0.0`, category `education`, runtime `1`, offline `full`, network `[]`, permissions `[]`, ageRating `4+`, entry `index.html`, minimumHostVersion `8.14.0`, status starts `draft`.
- Only `apps/seq-lab/` and `test/apps/seq-lab.test.ts` change until publishing; published artifacts (`releases.json`, `public/mini-apps/v1/...`) are created only by the repo CLI in the publish task. Do not edit shared browser tests, `kit/`, `contract/`, `tools/`, or workflows.
- Plain ES modules, no frameworks/build, no inline handlers/scripts, no `eval`, no remote assets, relative paths only. Call `host.ready()` after first render.
- All user-facing strings in `apps/seq-lab/src/strings.js` for all 11 locales (`en`, `ko`, `ja`, `zh-Hans`, `zh-Hant`, `fr`, `es`, `pt-BR`, `ru`, `nl`, `ar`) with identical keys and placeholders; all `miniapp.json` text fields localized the same 11 locales.
- US-first English spelling/examples. Sequence text is never stored in IndexedDB/localStorage or sent anywhere; only the selected tab is remembered in `prefs`.
- Accent teal (`--accent: #0f766e`, dark `#2dd4bf`); icon `waveform.path`, tint `#0F766E`; name **Sequence Lab** / **서열 연구소**.
- Input limit: 20,000 normalized characters. Allowed alphabet: `ACGTURYSWKMBDHVN` only; digits and whitespace are stripped after removing a leading FASTA `>` header line.

## Review Focus

1. **Mixed `T` and `U` with a forced molecule:** show `mixedWarning` and honor `Auto / DNA / RNA`; DNA uses `A↔T` (and `U→A`), RNA uses `A↔U` (and `T→A`), never silently producing a wrong complement.
2. **FASTA/lowercase/digit-padded paste:** header line ignored, digits and whitespace stripped, sequence uppercase; invalid character reports its 1-based position in the cleaned sequence.
3. **Sequence length boundary:** exactly 20,000 characters works; 20,001 returns `tooLong` with no freeze or partial output.
4. **Ambiguous IUPAC input:** ambiguity pairs complement correctly, ambiguous codons translate to `X`, GC% excludes ambiguous bases, and `NNN` shows `—` (never `NaN`) for GC/Tm.
5. **Short and trailing-base input:** translation drops 0–2 trailing bases, short sequences show the empty-protein note, and a 1-base sequence shows `—` for Tm.

---

### Task 1: Scaffold app and normalization/molecule logic

**Files:**
- Create: `apps/seq-lab/` scaffold from `template/` (or `npm run miniapps -- new seq-lab --id com.sobabear.seqlab --name "Sequence Lab"`), then `apps/seq-lab/src/sequence.js`, `test/apps/seq-lab.test.ts`.
- Modify: `apps/seq-lab/miniapp.json` with localized metadata for all 11 locales; `apps/seq-lab/src/strings.js` initial keys; `apps/seq-lab/icon.svg`.

**Interfaces:**
- Produces:
  - `normalizeSequence(input: string, options?: { maxLength?: number }) -> { ok: true, sequence: string, header: string | null, detected: 'dna' | 'rna', mixedTU: boolean, hasAmbiguous: boolean } | { ok: false, error: 'empty' | 'tooLong' | 'invalidChar', char?: string, position?: number, maxLength?: number }`
  - `resolveMolecule(mode: 'auto' | 'dna' | 'rna', detected: 'dna' | 'rna') -> 'dna' | 'rna'`
- Manifest fields: localized `name`, `subtitle`, `description`, `releaseNotes`, `privacy.summary`; `description` names students, molecular-biology researchers and lab scientists and states offline + not clinical/primer-design tool.

- [ ] **Step 1: Scaffold the draft app and metadata**

Run: `npm run miniapps -- new seq-lab --id com.sobabear.seqlab --name "Sequence Lab"`
Expected: `apps/seq-lab/` exists with `status: "draft"` and template files.

Replace `apps/seq-lab/miniapp.json` with version `1.0.0`, category `education`, runtime `1`, offline `full`, network `[]`, permissions `[]`, ageRating `4+`, icon `{"symbol":"waveform.path","tint":"#0F766E"}`, and localized fields in all 11 locales. Replace `icon.svg` with a simple teal sequence/helix mark.

- [ ] **Step 2: Write failing normalization tests**

Add `test/apps/seq-lab.test.ts` with at least:

```ts
import { normalizeSequence, resolveMolecule } from '../../apps/seq-lab/src/sequence.js';

test('normalizes FASTA, whitespace, digits and lowercase', () => {
  expect(normalizeSequence('>demo\n1 atg c\n2 gta\n')).toEqual({
    ok: true, sequence: 'ATGCGTA', header: 'demo', detected: 'dna', mixedTU: false, hasAmbiguous: false,
  });
});
test('detects RNA, mixed T/U and ambiguity', () => {
  expect(normalizeSequence('AUGC')).toMatchObject({ ok: true, detected: 'rna', mixedTU: false });
  expect(normalizeSequence('ATU')).toMatchObject({ ok: true, detected: 'dna', mixedTU: true });
  expect(normalizeSequence('NNN')).toMatchObject({ ok: true, hasAmbiguous: true });
});
test('reports empty, invalid character position and length cap', () => {
  expect(normalizeSequence('   ')).toEqual({ ok: false, error: 'empty' });
  expect(normalizeSequence('ACGTZ')).toEqual({ ok: false, error: 'invalidChar', char: 'Z', position: 5 });
  expect(normalizeSequence('A'.repeat(20001))).toEqual({ ok: false, error: 'tooLong', maxLength: 20000 });
});
test('resolves molecule mode', () => {
  expect(resolveMolecule('auto', 'rna')).toBe('rna');
  expect(resolveMolecule('dna', 'rna')).toBe('dna');
  expect(resolveMolecule('rna', 'dna')).toBe('rna');
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx jest test/apps/seq-lab.test.ts --runInBand`
Expected: FAIL because `sequence.js` does not exist.

- [ ] **Step 4: Implement normalization and molecule resolution**

Create `apps/seq-lab/src/sequence.js` with `ALLOWED_BASES = 'ACGTURYSWKMBDHVN'`, `normalizeSequence`, and `resolveMolecule` per the spec. Header is the first line without `>` when trimmed input starts with `>`; strip `\s` and digits; uppercase; empty → `empty`; length > maxLength → `tooLong`; validate allowed symbols and return first invalid char with 1-based cleaned position; `detected = 'rna'` only when U present and T absent; `mixedTU = T && U`; `hasAmbiguous` when any symbol outside `ACGTU`.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx jest test/apps/seq-lab.test.ts --runInBand`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/seq-lab test/apps/seq-lab.test.ts
git commit -m "Add Sequence Lab scaffold and sequence normalization"
```

---

### Task 2: Reverse complement and transcription

**Files:**
- Modify: `apps/seq-lab/src/sequence.js`, `test/apps/seq-lab.test.ts`.

**Interfaces:**
- Consumes: cleaned DNA/RNA sequences from Task 1.
- Produces:
  - `reverseComplement(sequence: string, molecule: 'dna' | 'rna') -> string`
  - `transcribe(sequence: string, molecule: 'dna' | 'rna') -> string`

- [ ] **Step 1: Write failing tests**

Add tests asserting:

```ts
expect(reverseComplement('ATGC', 'dna')).toBe('GCAT');
expect(reverseComplement('AUGC', 'rna')).toBe('GCAU');
expect(reverseComplement('ACGTMRWSYKVHDBN', 'dna')).toBe('NVHDBMRSWYKACGT');
expect(transcribe('ATGC', 'dna')).toBe('AUGC');
expect(transcribe('AUGC', 'rna')).toBe('AUGC');
```

Also test forced mixed strands: DNA `'ATU'` complement treats `U→A`; RNA `'ATU'` complement treats `T→A`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest test/apps/seq-lab.test.ts --runInBand`
Expected: FAIL because exports are missing.

- [ ] **Step 3: Implement the complement/transcription tables**

Use DNA map `A:T, T:A, C:G, G:C, U:A, R:Y, Y:R, S:S, W:W, K:M, M:K, B:V, V:B, D:H, H:D, N:N` and RNA map `A:U, U:A, T:A, C:G, G:C` plus the same ambiguity pairs. `reverseComplement` maps each character then reverses. `transcribe` replaces `T` with `U`; RNA input is unchanged.

- [ ] **Step 4: Run tests and commit**

Run: `npx jest test/apps/seq-lab.test.ts --runInBand` → PASS.

```bash
git add apps/seq-lab/src/sequence.js test/apps/seq-lab.test.ts
git commit -m "Add reverse complement and transcription"
```

---

### Task 3: Standard-code translation

**Files:**
- Modify: `apps/seq-lab/src/sequence.js`, `test/apps/seq-lab.test.ts`.

**Interfaces:**
- Consumes: normalized sequence.
- Produces: `translate(sequence: string, frame?: 1 | 2 | 3) -> { protein: string, length: number, stops: number }`
  - `protein` includes `*` stops and `X` for ambiguous codons; `length` counts residues excluding `*` (X counts); `stops` counts `*`; trailing incomplete codons ignored; `frame` defaults to 1.

- [ ] **Step 1: Write failing tests**

Add:

```ts
expect(translate('ATGGCCTAA')).toEqual({ protein: 'MA*', length: 2, stops: 1 });
expect(translate('ATGGCCTAA', 2)).toEqual({ protein: 'WP', length: 2, stops: 0 });
expect(translate('ATGGCCTAA', 3)).toEqual({ protein: 'GL', length: 2, stops: 0 });
expect(translate('ATN')).toEqual({ protein: 'X', length: 1, stops: 0 });
expect(translate('AUG')).toEqual({ protein: 'M', length: 1, stops: 0 });
expect(translate('TAA')).toEqual({ protein: '*', length: 0, stops: 1 });
expect(translate('AT')).toEqual({ protein: '', length: 0, stops: 0 });
```

Double-check frame 3 expectation by counting `ATGGCCTAA`: offset 2 gives `GGC` (G) and `CTA` (L) with one trailing `A` → `GL`, length 2, stops 0.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest test/apps/seq-lab.test.ts --runInBand`
Expected: FAIL because `translate` is missing.

- [ ] **Step 3: Implement translation**

Normalize `U` to `T`; use the 64-codon NCBI table 1 from the spec; any codon containing a non-ACGT symbol returns `X`; map `TAA/TAG/TGA` to `*`; loop while at least 3 bases remain starting at `frame - 1`; compute `length` by excluding `*` and `stops` by counting `*`.

- [ ] **Step 4: Run tests and commit**

Run: `npx jest test/apps/seq-lab.test.ts --runInBand` → PASS.

```bash
git add apps/seq-lab/src/sequence.js test/apps/seq-lab.test.ts
git commit -m "Add standard-code translation with reading frames"
```

---

### Task 4: Composition and Tm estimate

**Files:**
- Modify: `apps/seq-lab/src/sequence.js`, `test/apps/seq-lab.test.ts`.

**Interfaces:**
- Produces: `composition(sequence: string) -> { length: number, counts: { a,c,g,t,u,other }, percents: { a,c,g,t,u,other }, gcPercent: number | null, ambiguous: number, tm: number | null, tmMethod: 'wallace' | 'long' | null }`
  - Percentages sum to ~100 based on total length; `gcPercent = (G+C)/(A+C+G+T+U)*100` or `null` when no canonical bases; `tm` is `null` when `ambiguous > 0` or `length < 2`; Wallace for length ≤ 13, `64.9 + 41 * ((G+C) - 16.4) / length` for length ≥ 14.

- [ ] **Step 1: Write failing tests**

Add:

```ts
const four = composition('ATGC');
expect(four).toMatchObject({ length: 4, gcPercent: 50, ambiguous: 0, tm: 12, tmMethod: 'wallace' });
expect(four.counts).toEqual({ a: 1, c: 1, g: 1, t: 1, u: 0, other: 0 });
expect(composition('GGGCCCTTTTAAAA').tm).toBeCloseTo(34.4428571, 5);
expect(composition('GGGCCCTTTTAAAA').tmMethod).toBe('long');
expect(composition('ARR')).toMatchObject({ gcPercent: 0, ambiguous: 2, tm: null, tmMethod: null });
expect(composition('NNN')).toMatchObject({ gcPercent: null, tm: null, tmMethod: null, ambiguous: 3 });
expect(composition('A')).toMatchObject({ tm: null, tmMethod: null });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest test/apps/seq-lab.test.ts --runInBand`
Expected: FAIL because `composition` is missing.

- [ ] **Step 3: Implement composition and Tm**

Count case-insensitive bases; treat anything outside `ACGTU` as `other`; build percentages from total length; compute GC% excluding ambiguous with `null` when denominator is 0; compute Tm only when `ambiguous === 0 && length >= 2` using Wallace at ≤13 and the long formula at ≥14; return `tmMethod` accordingly.

- [ ] **Step 4: Run tests and commit**

Run: `npx jest test/apps/seq-lab.test.ts --runInBand` → PASS.

```bash
git add apps/seq-lab/src/sequence.js test/apps/seq-lab.test.ts
git commit -m "Add composition counts and Tm estimate"
```

---

### Task 5: Mobile UI, all locales, and screenshots

**Files:**
- Create/replace: `apps/seq-lab/src/app.js`, `apps/seq-lab/src/app.css`, `apps/seq-lab/src/index.html`, `apps/seq-lab/src/strings.js`; create `apps/seq-lab/screenshots.js`.
- Modify: `apps/seq-lab/miniapp.json` if metadata needs final copy; `test/apps/seq-lab.test.ts`.

**Interfaces:**
- Consumes all `sequence.js` exports from Tasks 1–4 and `kit/` helpers.
- Produces UI selectors used by screenshots: `.sequence-input`, `.molecule-chips`, `.example-button`, `.mk-segments`, `.result-card`, `.result-output`, `.copy-result`, `.tab-note`.

- [ ] **Step 1: Write failing UI-support tests**

Add a localization/manifest test in `test/apps/seq-lab.test.ts` asserting:
- `Object.keys(STRINGS)` equals the 11 locales; all locale key sets equal `en`; all values non-empty; placeholder sets match `en`.
- `miniapp.json` is version `1.0.0`, runtime 1, permissions `[]`, network `[]`, and has all 11 locales for `name`, `subtitle`, `description`, `releaseNotes`, and `privacy.summary`.
- Required keys exist in `en` and `ko`: `title`, `subtitle`, `sequenceLabel`, `placeholder`, `molecule`, `modeAuto`, `modeDna`, `modeRna`, `example`, `emptyHint`, `invalidChar`, `tooLong`, `mixedWarning`, `alreadyRna`, `copy`, `copied`, `copyFailed`, `tabRevcomp`, `tabTranscribe`, `tabTranslate`, `tabComposition`, `revcompNote`, `transcribeNote`, `translateNote`, `frame`, `proteinLength`, `stopCount`, `noProtein`, `compositionLength`, `gcContent`, `gcExcludesAmbiguous`, `baseA`, `baseC`, `baseG`, `baseT`, `baseU`, `baseOther`, `tmEstimate`, `tmNote`, `privacy`.

Run: `npx jest test/apps/seq-lab.test.ts --runInBand` → FAIL until strings/manifest exist.

- [ ] **Step 2: Implement the UI shell**

`app.js`:
- Initialize `t = createI18n(STRINGS)`, `document.documentElement.lang = t.locale`, `dir = t.dir`, `document.title = t('title')`.
- State: `tab` from `prefs` (`revcomp|transcribe|translate|composition`, default `revcomp`), `moleculeMode` (`auto|dna|rna`, default `auto`), `frame` (`1|2|3`, default `1`). Never store the sequence.
- Persistent textarea `.sequence-input` with `placeholder`, `aria-label=t('sequenceLabel')`; molecule chips `.molecule-chips` with 3 buttons (`modeAuto`, `modeDna`, `modeRna`) using `aria-pressed`; `.example-button` loading `ATGGCCATTGTAATGGGCCGCTGAAAGGGTGCCCGATAG`; status/error paragraph with `role="alert"`.
- Call `normalizeSequence` on every input; when invalid show localized error (`invalidChar` with char/position, `tooLong` with maxLength) and clear result; when empty show `emptyHint`; when `mixedTU` show `mixedWarning`; resolve molecule with `resolveMolecule`.
- Render 4 `segments` tabs and an update function for the active tab:
  - Reverse complement: output `<pre class="result-output">`, length, copy button + `.tab-note` t('revcompNote').
  - Transcribe: output, `alreadyRna` note when molecule is RNA, copy.
  - Translate: `select` frame `+1/+2/+3`; protein output or `noProtein`; rows for `proteinLength` and `stopCount`; copy includes output.
  - Composition: rows `compositionLength`, `gcContent` (`—` when null), base counts/percentages, `tmEstimate` (`—` when null), note `tmNote`; if ambiguous > 0 also show `gcExcludesAmbiguous`; copy summary button.
- Switching tabs/input/frame/molecule updates immediately; copy uses `copyText` + `toast`. Add `header(t('title'), t('subtitle'))`, privacy note, and `host.ready()` after first render.

`app.css`: teal accent, wrapping monospace output (`direction: ltr; unicode-bidi: isolate; white-space: pre-wrap; overflow-wrap: anywhere; text-align: left`), touch-friendly copy/chip buttons, mobile 320px layout, dark accents.

- [ ] **Step 3: Populate strings in all 11 locales**

Create `strings.js` with every key above in all 11 locales (`en`, `ko`, `ja`, `zh-Hans`, `zh-Hant`, `fr`, `es`, `pt-BR`, `ru`, `nl`, `ar`), matching placeholders. Korean title `서열 연구소`; English copy uses US spelling. Ensure `invalidChar` uses `{char}` and `{position}`, `tooLong` uses `{maxLength}`, `tmNote` explains rough estimate/not primer design.

- [ ] **Step 4: Add screenshots and verify UI**

Create `screenshots.js`:
- `1-light` light/en-US: click `.example-button` (Reverse complement tab stays default).
- `2-dark` dark/en-US: click `.example-button`, then click `.mk-segments button:nth-child(3)` (Translate).

Run:
```bash
npx jest test/apps/seq-lab.test.ts --runInBand
npm run miniapps -- build seq-lab
npm run miniapps -- screenshots seq-lab
```
Expected: tests PASS, build succeeds under 1 MiB, screenshots written. View both screenshots; smoke-check the preview with Puppeteer at 390 px and 320 px (input, tabs, copy, errors, RTL/Arabic accent) without editing shared browser tests.

- [ ] **Step 5: Commit**

```bash
git add apps/seq-lab test/apps/seq-lab.test.ts
git commit -m "Add Sequence Lab interface, translations and screenshots"
```

---

### Task 6: Publish, verify, and deploy

**Files:**
- Modify: `apps/seq-lab/miniapp.json` (`status: "published"`), generated `releases.json`, `public/mini-apps/v1/...`.

- [ ] **Step 1: Run focused checks and publish**

From a clean worktree based on latest `origin/main`:
```bash
npx jest test/apps/seq-lab.test.ts test/contract.test.ts test/platform.test.ts test/published.test.ts --runInBand
npm run miniapps -- publish seq-lab
npm run miniapps -- verify
```
Expected: tests PASS; publish says `published seq-lab 1.0.0` and signs a new catalog sequence; `verify: ok`.

- [ ] **Step 2: Commit, push, deploy, and verify live**

```bash
git add apps/seq-lab test/apps/seq-lab.test.ts releases.json public/mini-apps
git commit -m "Add Sequence Lab mini-app and publish 1.0.0"
git fetch origin && git push origin HEAD:main
npm run deploy
```
Expected: push fast-forwards `main`; deploy uploads `com.sobabear.seqlab/1.0.0`; live catalog matches local and package SHA-256 matches; `/mini-apps/seq-lab/launch` returns 302 to the browser copy. Also copy final `apps/seq-lab` and test back to the working checkout and remove the temporary worktree/branch.
