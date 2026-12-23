# Installation

Build 56. There is no build step and there are no dependencies. The whole application is
static files.

## Run it locally

```bash
git clone https://github.com/ahmedelhadad5699-eg/NurseVerse-Complete-Clinical-Simulation.git
cd NurseVerse-Complete-Clinical-Simulation
python3 -m http.server 8080
```

Then open `http://localhost:8080/`.

A local server is required because the application uses ES modules: opening `index.html`
directly from the file system will not load them in any current browser.

Any static server works. `npx serve`, `php -S localhost:8080`, or a web server of your choice.

## Run the tests

```bash
node tests.mjs
```

Node 20 or newer. No packages to install. Expected result for build 56: 94 tests, 94 pass.

## Walk the cases headlessly

```bash
node walk-audit.mjs                 # every case, ten minutes, nothing done
node walk-audit.mjs er-asthma       # one case
node walk-batch1.mjs                # sepsis, ward UTI, fast AF, right and wrong
node walk-batch2.mjs                # surgical, asthma, ICU, isolation, paediatric
node walk-batch3.mjs                # theatre count, dialysis
node walk-narration.mjs             # the narration-only guard, every case
```

## Deploy

The live copy is served by GitHub Pages from the `main` branch of
`ahmedelhadad5699-eg/NurseVerse-Complete-Clinical-Simulation`.

To publish a change:

1. Bump the version in `index.html` (three `?v=` tokens) and in `build.json`.
2. Bump the same token in the imports at the top of `app.js`.
3. Upload the changed files to the repository root through the GitHub web interface.
4. Confirm the file landed by reading it back from `raw.githubusercontent.com` before
   uploading anything else.
5. Reload the page and check `build.json` and the module list the page actually fetched.

The token exists because GitHub Pages caches each module URL for about ten minutes. A file
replaced under the same URL can be served stale, and a page that mixes two versions of the
engine is a bug that looks like a clinical bug.

## Requirements

- A browser with ES modules and Web Audio: any current Chrome, Safari, Firefox or Edge.
- No account, no network connection after the first load, no storage permission.
- Phone: designed for a 390 by 844 viewport and verified there; see `PERFORMANCE.md`.

## What is deliberately absent

No backend, no database, no analytics, no cookies, no tracking, no external API calls. The
application makes no network requests after loading its own files.
