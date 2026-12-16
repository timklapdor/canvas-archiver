# Canvas Screenshot Tools

Capture every page of a Canvas course as a PNG, including YouTube, H5P, Kaltura and other embeds that ordinary screenshot tools leave blank.

## What it solves

- **Blank embeds.** Lazy-loaded iframes only load and paint when they are on screen. The tool scrolls each page, then stretches the browser window to the full page height before capturing, so every embed is "on screen" at once.
- **Blank space above the content.** Earlier versions mixed up screen and page coordinates. Captures now crop exactly to the content area (`#content-wrapper` by default).
- **University SSO.** You log in yourself in the browser window the tool opens, then click Continue (or press ENTER in the terminal).
- **Problem pages.** Re-shoot any page on its own. If it was captured in a course run, the existing file is replaced in place.

## Setup (once)

1. Install [Node.js](https://nodejs.org) 18 or newer.
2. Open a terminal in this folder and run:
   ```bash
   npm install
   cp .env.example .env
   ```
   `npm install` also downloads the Chrome that Puppeteer drives (about 150 MB).
3. Open `.env` and set `CANVAS_URL` and `CANVAS_API_TOKEN`.
   Get a token in Canvas under **Account > Settings > New access token**. The token only needs read access to courses you can already see.

On a Mac you can skip steps 2 and 3 for now and double-click **Start Canvas Screenshots.command**. It installs what it needs and opens the web GUI.

## Using the web GUI

```bash
npm start
```

Your browser opens at `http://localhost:3000`. Pick a tab:

| Tab | Use it to |
|---|---|
| Whole courses | Capture the home page, syllabus, overviews, pages, assignments, discussions, quizzes and module items for one or more course IDs |
| Page list | Capture specific URLs, for example pages that came out wrong |
| Local HTML | Capture an exported or static site by following the links on its `index.html` |

When you start a run, a Chrome window opens. Log in, then click **Continue** in the GUI. Tick "Let me check each page" to approve every capture yourself (click play on a video first, for example).

The GUI only listens on your own computer. A token typed into the form is used for that run only and never saved.

## Using the terminal instead

| Command | Reads its list from |
|---|---|
| `npm run course` | `courses.txt` (one course ID per line) |
| `npm run pages` | `pages.txt` (one URL per line) |
| `npm run manual` | `pages.txt`, pausing before each capture |
| `npm run local` | `LOCAL_INDEX_FILE` in `.env` |

Press ENTER in the terminal when the tool asks you to log in or check a page.

## Output

```
screenshots/
├── 86391_introduction_to_business/
│   ├── 001_home_course_home.png
│   ├── 005_page_week_1_overview.png
│   └── manifest.json        title, type, URL and status of every file
├── local_my_export/
└── summary.json             totals for the last course run
```

## If captures still look wrong

| Problem | Try |
|---|---|
| An embed is blank or shows a spinner | Raise `SLOW_IFRAME_EXTRA_WAIT` (for example 10000), or re-shoot the page with manual checking on |
| The capture cuts off content or includes the Canvas menus | Change `ELEMENT_SELECTOR` (right-click the content in Chrome, Inspect, and find the wrapping element's id or class). Use `null` for the whole page |
| Some pages show "Page not found" | The token or your login cannot see them, or they are unpublished |
| An embed near the bottom of a very long page is blank | Chrome can only keep the first 16,000 px "on screen". Re-shoot that page with manual checking on and scroll to the embed before capturing |
| `Canvas API 401` | The token is wrong or expired |

## What the tool reads from Canvas

Only course structure: course name and code, plus the title and URL of each page, assignment, discussion, quiz and module item. It does not read student data, submissions or grades. Screenshots are taken by visiting the pages as you, in the browser window you logged into.

## Project layout

```
server.js                    web GUI server
public/                      web GUI page
course-screenshots.js        whole courses
page-screenshots.js          page list (add --manual to check each page)
page-manual-screenshots.js   shortcut for page list with --manual
local-screenshots.js         local HTML site
lib/config.js                settings from .env, list files and the GUI
lib/canvas.js                Canvas API calls
lib/capture.js               loading, waiting and capture logic shared by all scripts
example/                     small test site with lazy embeds
```

## Licence

MIT
