# Building a mini-app with AI

You can add a complete mini-app by talking to an AI agent. This repository is deliberately friendly
to that: there is no build step, most rules are checked by the build, and the tests run in seconds,
so the agent gets fast, concrete feedback instead of guessing.

You do not need a signing key. You do need to review what the agent made.

## Before you start

- Node.js 22 or later and git.
- An agent that can read files and run commands in the repository: Claude Code, OpenAI Codex,
  Cursor, a GitHub Copilot agent, Gemini CLI, or a chat model where you paste the files.
- You do not need an Apple or Google developer account, a phone, or publishing rights. Those are
  maintainer steps.

## Give the agent the right context

Point the agent at these files before it writes code. It should read them itself; if your tool
cannot read the repository, paste them into the conversation.

| File | Why |
| --- | --- |
| [`AGENTS.md`](../AGENTS.md) | The canonical workflow: research, scaffold, test, publish. Start here. |
| [`docs/developer-guide.md`](developer-guide.md) | The kit (`h`, `render`, `header`, `openStore`), text, storage and host context. |
| [`contract/README.md`](../contract/README.md) | Every manifest field and limit. Sections 2, 3 and 5 matter most. |
| [`CONTRIBUTING.md`](../CONTRIBUTING.md) | What a pull request may touch and what reviewers check. |
| [`CLAUDE.md`](../CLAUDE.md), [`GEMINI.md`](../GEMINI.md) and [`.github/copilot-instructions.md`](../.github/copilot-instructions.md) | Tool-specific entry points. They repeat the non-negotiables and point back to `AGENTS.md`. |
| [`docs/native-media-bridge.md`](native-media-bridge.md) | Runtime 2, only if the app handles photos or videos. |
| [`docs/native-host-ui-bridge.md`](native-host-ui-bridge.md) | Runtime 3, only if the app needs the screen, navigation, dialogs, links or clipboard. |
| [`docs/native-data-bridge.md`](native-data-bridge.md) | Runtime 4, only if the app saves files, shares generated content, uses haptics, reads the clipboard, or needs app-scoped local or secure storage. |
| [`docs/native-device-bridge.md`](native-device-bridge.md) | Runtime 5, only if the app needs the device's location, local reminders, a code or document scan, text from a photo, speech, a picked contact, the torch or motion sensors. |
| [`docs/native-input-bridge.md`](native-input-bridge.md) | Runtime 6, only if the app receives shares or links with a launch context, builds app links, opens another mini-app, imports existing files, or records and transcribes audio. |

The short version the agent must not miss:

- Only `apps/<slug>/` and `test/apps/<slug>.test.ts` change in an app pull request.
- Plain ES modules. No framework, no bundler, no `kit/` edits.
- No inline scripts or handlers, no `eval`, no iframes, no remote assets, relative paths only.
- `network` stays empty unless a feature truly needs a server.
- `runtime: 1` and `permissions: []` by default.
- Call `host.ready()` after the first render, and keep durable data in `openStore()`.
- `status` stays `"draft"`. Never publish, never edit `releases.json` or `public/mini-apps/`.

## Prompts that work

### A new mini-app

Replace the name, slug and job with your idea:

```text
Read AGENTS.md, docs/developer-guide.md and contract/README.md first.

Create a mini-app called "Tip Split" (slug: tip-split) that splits a bill with a tip and
rounds each share up to a whole dollar. One job, fully offline, runtime 1, plain ES modules,
English and Korean strings, durable settings through openStore(). Put the math in a pure
module, add tests in test/apps/tip-split.test.ts, then run npx jest,
npm run miniapps -- build tip-split and npm run miniapps -- screenshots tip-split.
Fix everything until those pass. Do not touch releases.json, public/mini-apps/, kit/,
contract/ or tools/. Leave status "draft" and show me the screenshots.
```

### Add a feature to an existing app

```text
Read AGENTS.md first. Add a "recent conversions" list to apps/units: keep the last 10
conversions in openStore with a migration that is safe to run twice, show them under the
result, and add a clear action. Keep everything offline. Bump version to the next minor and
update releaseNotes in miniapp.json. Do not change kit/, contract/ or tools/. Run:
npx jest && npm run test:browser && npm run miniapps -- build units
Then show me the diff and the screenshots.
```

### Review before you open a pull request

```text
Review apps/tip-split against AGENTS.md, CONTRIBUTING.md and contract/README.md. Look for:
scope violations, inline scripts or remote assets, undeclared network calls, missing
host.ready(), hard-coded English strings, data stored only in localStorage, tests that do
not cover the edge cases, and a privacy summary that does not match the code.
List each problem with file and line, then fix them. Do not publish anything.
```

### A chat tool that cannot read the repository

Paste this along with the link to the repository:

```text
You are helping me add a mini-app to https://github.com/WAI-laboratory/Open-Mini-Apps.
Read AGENTS.md, docs/developer-guide.md and contract/README.md in that repository.

Rules: change only apps/<slug>/ and test/apps/<slug>.test.ts; plain ES modules; no inline
scripts, eval, iframes or remote assets; network [] unless required; runtime 1 by default;
call host.ready(); strings in strings.js with en and ko; durable data through
openStore(); status "draft"; never edit releases.json or public/mini-apps/.

Give me the complete files, the commands to run, and a checklist of what could still be
wrong. Do not claim the tests passed unless you actually ran them.
```

## What the agent does

A good session looks like this:

1. It reads the rules and checks that the idea is not already a host feature.
2. It runs `npm run miniapps -- new <slug> --id io.github.<you>.<name> --name "<Name>"`.
3. It writes the app and its logic tests.
4. It runs `npx jest`, `npm run test:browser` and `npm run miniapps -- build <slug>`.
5. It renders screenshots and inspects them.
6. It stops with `status: "draft"` and a summary of what changed.

If the agent starts publishing, editing generated files, changing the kit for one app, or adding a
library it cannot vendor, stop it and restart with the prompt above.

## What to check yourself

AI is good at the boilerplate. You are responsible for whether the tool is honest and useful.

- **The listing.** Does the name, subtitle and description describe exactly what the app does?
- **The privacy summary.** Does it match the code? If the app stores names or amounts, say so.
- **Offline behavior.** Turn off the network and use the app. Does it still do its job?
- **Empty and invalid input.** Clear every field and press every button. Does it explain itself?
- **Small screens and dark mode.** Read the screenshots at phone size.
- **No surprises.** No hidden fetch calls, no tracking, no fake system dialogs or password fields.
- **One job.** If the app needs a paragraph to explain, it is probably two apps.

## Commands to run

```bash
npx jest
npm run test:browser
npm run miniapps -- build <slug>
npm run miniapps -- screenshots <slug>
npm run miniapps -- verify
```

`verify` checks the catalog, signatures, packages and sources. It needs no signing key and is the
last gate before a maintainer publishes.

## If something fails

| Message or symptom | What it means |
| --- | --- |
| `network must be empty` | The app calls `fetch` but the manifest declares no origin. Remove the call, or declare the https origin and set `offline: "partial"`. |
| `inline script` or `eval` | Move the code into a module file. The CSP blocks inline code and dynamic evaluation. |
| `remote asset` | Download the asset into the package, or remove it. Hosts block remote scripts, styles, fonts and images. |
| `not in the allowed files` | The pull request touched the kit, contract or tools. Split that into its own change. |
| `verify` fails on a published version | Published files are immutable. Bump `version` and publish a new release. |
| Screenshots look empty | The app probably throws before `host.ready()`. Open the preview and read the browser console. |

## Sharing it

Fork the repository, commit the app and its tests, and open a pull request. [CONTRIBUTING.md](../CONTRIBUTING.md)
explains what reviewers look for. A maintainer publishes accepted apps with the signing key; see
[the publishing guide](publishing.md).
