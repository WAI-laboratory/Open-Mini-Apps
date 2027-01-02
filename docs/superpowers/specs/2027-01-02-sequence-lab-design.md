# Sequence Lab — design

**Date:** 2027-01-02
**Status:** awaiting approval
**App:** `apps/seq-lab/` — **Sequence Lab** (`com.sobabear.seqlab`, slug `seq-lab`)

## Intent and why

Students, molecular-biology researchers and lab scientists often need quick answers about a short DNA or RNA sequence while away from a desktop: reverse complement for a primer, the RNA copy of a construct, the protein encoded by a reading frame, or the GC composition and a rough melting-temperature estimate. Existing web tools require pasting unpublished sequences into a third-party server; desktop sequence suites are heavy and do not fit a phone.

Sequence Lab is a small, private, offline mini-app with one persistent sequence input and four instant action tabs: **Reverse complement**, **Transcribe**, **Translate** and **Composition**. Nothing is uploaded, stored or sent. The user chose the focused converter (approach A) over a FASTA batch workspace and over a broader molecular-biology bench suite.

## Goals

- One persistent sequence textarea (raw sequence or single-record FASTA); switching tabs never clears the input.
- **Input cleaning:** ignore a leading FASTA `>` header line, strip whitespace and digits, uppercase the sequence, and report invalid IUPAC characters with their position. Accept IUPAC nucleotide codes `A C G T U R Y S W K M B D H V N`.
- **Molecule mode:** `Auto` / `DNA` / `RNA` chips. Auto resolves to RNA when `U` is present without `T`, otherwise DNA; if both `T` and `U` are present, show a warning and let the user pick the molecule. Outputs recompute live.
- **Reverse complement:** complement with IUPAC ambiguity pairs and reverse the order, using the DNA (`A↔T`) or RNA (`A↔U`) pairing.
- **Transcribe:** DNA to RNA (`T→U`); if the molecule is RNA, return the sequence unchanged with a short note.
- **Translate:** standard genetic code (NCBI table 1), reading-frame selector `+1 / +2 / +3`, one-letter amino acids, `*` for stop codons and `X` for codons containing ambiguous bases; trailing incomplete codons are ignored. Show protein length (residues excluding `*`; `X` counts as one residue) and stop-codon count separately.
- **Composition:** total length, counts of `A C G T U` and ambiguous bases, GC% (excluding ambiguous symbols), and a clearly labelled rough Tm estimate for unambiguous sequences.
- **Mobile-first UI:** large textarea and copy button, monospace output with wrapping, tabs as horizontally scrollable `segments`, example sequence button, localized errors, light/dark theme, 320 px width, RTL.
- Full 11-locale UI and manifest, package well under 1 MiB, runtime 1, offline, no permissions or network.

## Non-goals

- No FASTA batch processing, multi-record tables, ORF finder, motif search, restriction maps or multiple-sequence alignment in v1.
- No primer design, PCR master-mix calculator, cell-count calculator or clinical/genetic interpretation.
- No nearest-neighbour Tm, salt/concentration inputs, molecular-weight calculation or spectrophotometric conversions in v1.
- No file import/export bridge, sharing bridge, widgets or IndexedDB persistence of sequences.
- No sequence history, account or sync.

## Anti-goals

- Not a bioinformatics workbench squeezed into a phone. Keep one input and four focused answers.
- Never claim laboratory, diagnostic or assay-design validity. Tm is a rough study estimate; translations are standard-code reference only.
- Never store or transmit the sequence. Only the selected tab may be remembered as a UI preference.
- Never silently guess a wrong molecule or translate through an invalid character; show the problem.

## Constraints from this repository

- Only `apps/seq-lab/` and `test/apps/seq-lab.test.ts` change during implementation, plus the published artifacts produced by the repo CLI (`releases.json`, `public/mini-apps/v1/...`) when publishing. Do not edit shared browser tests, `kit/`, `contract/`, `tools/` or workflows.
- Plain ES modules, no build step, no frameworks, no inline scripts/handlers, no `eval`, iframes, remote assets or root-absolute paths. Relative paths only.
- Strings live in `strings.js` for all 11 locales (`en`, `ko`, `ja`, `zh-Hans`, `zh-Hant`, `fr`, `es`, `pt-BR`, `ru`, `nl`, `ar`) with identical keys and `{placeholders}`. `miniapp.json` is localized the same way. Call `host.ready()` after the first render.
- US first: US spelling and examples in English; no Korean-only conventions in English or non-Korean locales.
- Pure logic lives in DOM-free modules and is tested in Jest. Screenshots are driven by `apps/seq-lab/screenshots.js`.
- Existing `Chemistry` handles elements, molar mass, solutions, pH and gas laws; `Golden Hour` handles sun/moon data. Sequence Lab does not duplicate them.

## Runtime and manifest

```json
{
  "schemaVersion": 1,
  "id": "com.sobabear.seqlab",
  "slug": "seq-lab",
  "version": "1.0.0",
  "category": "education",
  "executionMode": "packaged-web",
  "offline": "full",
  "entry": "index.html",
  "runtime": 1,
  "minimumHostVersion": "8.14.0",
  "network": [],
  "permissions": [],
  "ageRating": "4+",
  "icon": { "symbol": "waveform.path", "tint": "#0F766E" },
  "status": "draft"
}
```

- Name: **Sequence Lab** / **서열 연구소** (localize the other nine locales).
- Category: `education` (broadest fit alongside Chemistry / Circuit Bench / Electronics).
- Accent: teal (`--accent: #0f766e`, dark `#2dd4bf`); custom `icon.svg` with a simple sequence/helix mark.
- No network, no native operations, no widget, no storage keys. Remember the selected tab in `prefs` only.

## Product design

### Shell and input

- `header(title, subtitle)`.
- **Sequence** label + monospace textarea, default empty with placeholder `ATGCGTACGT...`; `autocapitalize="off"`, `autocorrect="off"`, `spellcheck="false"`, `inputmode="text"`.
- Under the textarea: molecule chips **Auto / DNA / RNA** (default Auto), **Try example** button and a live status/warning line. Example sequence: `ATGGCCATTGTAATGGGCCGCTGAAAGGGTGCCCGATAG`.
- Below: `segments` tabs **Reverse complement**, **Transcribe**, **Translate**, **Composition** (horizontally scrollable on mobile). Tab choice persists in `prefs`; sequence text is never saved.
- Each tab renders a result card with a prominent monospace output (or result rows for Composition), a **Copy** button with toast, and a short note explaining assumptions.
- On empty input, show a gentle empty hint. On invalid input, show a localized alert (error role) with the invalid character and 1-based position; no stale output remains.
- Privacy note: "Sequences stay on this device. Nothing is stored or sent."

### Cleaning and validation (`sequence.js`)

`normalizeSequence(input, { maxLength = 20000 })`:

1. Keep the first line as `header` when the trimmed text starts with `>` (without the `>`); ignore the header for analysis.
2. Remove all whitespace and ASCII digits; uppercase the rest.
3. If empty → `{ ok: false, error: 'empty' }`.
4. If longer than `maxLength` (20,000 characters) → `{ ok: false, error: 'tooLong', maxLength }`.
5. Allowed symbols: `A C G T U R Y S W K M B D H V N`. The first disallowed character returns `{ ok: false, error: 'invalidChar', char, position }` where `position` is 1-based in the cleaned string.
6. `detected`: `'rna'` if `U` appears and `T` does not; `'dna'` if `T` appears and `U` does not; if neither appears, `'dna'`; if both appear, `'dna'` plus a `mixedTU` warning.
7. Returns `{ ok: true, sequence, header, detected, hasAmbiguous }`.

`resolveMolecule(mode, detected)` returns `mode === 'auto' ? detected : mode`. The UI shows a short warning when both `T` and `U` are present; the molecule chips still let the user force DNA or RNA.

### Reverse complement

- DNA complements: `A↔T`, `C↔G`, `R↔Y`, `S↔S`, `W↔W`, `K↔M`, `B↔V`, `D↔H`, `N↔N`; `U→A` for a forced/mixed DNA strand.
- RNA complements: `A↔U`, `C↔G`, `R↔Y`, `S↔S`, `W↔W`, `K↔M`, `B↔V`, `D↔H`, `N↔N`; `T→A` for a forced/mixed RNA strand.
- Reverse the complemented string. Preserve length; output uppercase and contiguous.
- Result card shows the reverse complement in a wrapped monospace block, length, and Copy.

### Transcribe

- Convert `T` to `U` and leave every other allowed symbol unchanged (DNA → RNA).
- When the resolved molecule is RNA, return the cleaned sequence unchanged and show the note "Input is already RNA." Copy works in both cases.

### Translate

- Normalize `U` to `T` before codon lookup. Standard genetic code table 1:
  - `TTT/TTC F`, `TTA/TTG L`, `CTT/CTC/CTA/CTG L`, `ATT/ATC/ATA I`, `ATG M`, `GTT/GTC/GTA/GTG V`,
  - `TCT/TCC/TCA/TCG S`, `CCT/CCC/CCA/CCG P`, `ACT/ACC/ACA/ACG T`, `GCT/GCC/GCA/GCG A`,
  - `TAT/TAC Y`, `TAA/TAG *`, `CAT/CAC H`, `CAA/CAG Q`, `AAT/AAC N`, `AAA/AAG K`,
  - `GAT/GAC D`, `GAA/GAG E`, `TGT/TGC C`, `TGA *`, `TGG W`,
  - `CGT/CGC/CGA/CGG R`, `AGT/AGC S`, `AGA/AGG R`, `GGT/GGC/GGA/GGG G`.
- Reading frame select `+1`, `+2`, `+3` (default `+1`), starting at index `frame - 1`; translate complete non-overlapping codons only; drop 0–2 trailing bases.
- Any codon containing an ambiguous symbol translates to `X`.
- Result shows the one-letter protein (including `*` markers), protein length excluding stops (`X` counts as a residue), stop count, and Copy. Empty protein (sequence shorter than one codon) shows a localized empty-output note.

### Composition and Tm

- Total length, counts and percentages for `A`, `C`, `G`, `T`, `U` and ambiguous symbols (`other`). Percentages are based on total length.
- **GC%:** `(G + C) / (A + C + G + T + U) × 100`; when ambiguous symbols exist, show the note that GC% excludes them. If there are no canonical bases at all (for example `NNN`), return `null` and display `—` — never `NaN`.
- **Tm estimate** only when there are no ambiguous symbols and length ≥ 2:
  - length ≤ 13: Wallace rule `Tm = 4 × (G + C) + 2 × (A + T + U)` °C (DNA/RNA treated as single strand).
  - length ≥ 14: `Tm = 64.9 + 41 × ((G + C) − 16.4) / length` °C.
- Label clearly as a rough estimate for learning/quick checks, not primer design; no salt/concentration correction. If ambiguous symbols or length < 2, show `—` and omit the estimate.
- Result card layout: row list `Length`, `GC content`, `A/C/G/T/U/Other`, `Tm estimate`, plus copyable summary.

### Accessibility and appearance

- All inputs have visible labels or `aria-label`; errors have `role="alert"`; outputs are readable text blocks and copy buttons are at least 44 px tall.
- Output blocks use `white-space: pre-wrap; overflow-wrap: anywhere; direction: ltr; unicode-bidi: isolate; text-align: left;` so sequences remain readable in RTL locales.
- 320 px width must not overflow; long sequences scroll vertically with the page; buttons wrap.
- Dark mode uses the existing teal accent override; screenshots: `1-light` (Reverse complement tab with example) and `2-dark` (Translate tab with frame selector).

## Localized content

`strings.js` includes every UI and error key in all 11 locales with matching placeholders (only `{char}`, `{position}`, `{maxLength}`, `{length}`, `{count}`, etc. where used). `miniapp.json` localizes `name`, `subtitle`, `description`, `releaseNotes` and `privacy.summary`. English description names the audience (students, molecular-biology researchers and lab scientists), what it does, offline operation and that it is not a clinical or primer-design tool.

## Testing and verification

- **Logic tests** (`test/apps/seq-lab.test.ts`) using the pure module:
  - normalization: FASTA header removal, whitespace/digit stripping, lowercase uppercasing, empty input, invalid character position, max-length guard, DNA/RNA detection and mixed T/U warning;
  - reverse complement: `ATGC → GCAT`, RNA `AUGC → GCAU`, IUPAC ambiguity pairs, mixed forced molecule;
  - transcription: `ATGC → AUGC`, RNA unchanged note/path;
  - translation: `ATGGCCTAA → MA*`, frame shifts, ambiguous codon → `X`, trailing bases ignored, stop codons, short sequence;
  - composition: known counts, GC% excluding ambiguous, Wallace and long-sequence Tm values, ambiguous sequence has no Tm;
  - 11-locale key/placeholder parity and manifest localization.
- **Build and browser smoke:** `npm run miniapps -- build seq-lab`, local preview at 390 px and 320 px, light/dark screenshots, verify copy and tab persistence via a short Puppeteer/manual check; do not edit shared browser test files.
- **Publish:** set status `published`, publish 1.0.0 via repo CLI, verify catalog/package, commit app + test + `releases.json` + `public/` artifacts on latest `main`, push and deploy.

## What is left to the builder

- Exact localized wording for all 11 locales; keep scientific terms accurate and the Tm/mixed-base cautions explicit.
- Final icon drawing, placeholder/example wording, and whether composition rows use compact list or card styling consistent with existing apps.
- Minor visual decisions (tab label shortening if needed, spacing) as long as the mobile goals and tests hold.
