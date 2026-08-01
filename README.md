# Schedule Reformatter

**Live site: https://arctic-mech.github.io/Schedule/**

Upload the GC's Gantt-chart schedule PDF and get back a clean, sortable,
sequential list of every task — pick rows to highlight, then export a new
PDF with your highlights baked in.

Everything runs in your browser. There is no server and no upload: the PDF
is read locally on your phone or laptop and never leaves the device.

## What it does

The GC's monthly schedule export (MS Project style) is a huge multi-page
Gantt chart: task names, durations, and dates are crammed next to a wide
timeline drawing, tasks are grouped by trade/WBS outline rather than by
date, and long task names are visually clipped. This tool:

1. Reads the task table (ID, Task Name, Duration, Start, Finish), ignoring
   the timeline drawing, into a flat list.
2. Shows it sorted chronologically by Start date — click any column header
   (or use the Sort control on a phone) to re-sort by ID, name, duration,
   start, or finish.
3. Lets you check off as many rows as you want to highlight them.
4. Exports the current view — same order, same filter, your highlighted
   rows in yellow — as a new PDF.

## Using it

Open https://arctic-mech.github.io/Schedule/ and either drag the PDF onto
the page (desktop) or tap **Choose File** (iPhone — works with Files,
iCloud Drive, or straight from a Mail attachment). Bookmark it or add it
to your home screen and it works like an app.

On a phone the table collapses into one card per task so nothing runs off
the side of the screen; tap a card anywhere to highlight it.

## How the parsing works

`assets/parser.js` uses [pdf.js](https://mozilla.github.io/pdf.js/), which
returns every text run in the PDF along with its position on the page.
Rather than assuming a fixed layout, the parser:

- reads the real column x-positions off the page's own
  `ID / Task Name / Duration / Start / Finish` header row, and
- locates where the Gantt timeline begins, discarding everything to its
  right (month labels, the weekday ruler, and date labels drawn on the
  bars) so only the table is read.

Each task row then arrives as a group of text runs sharing a y position. A
task name too long for its column still comes back complete — the PDF only
clips it visually — and a name the export wrapped onto a second line
appears as a follow-on group holding just name-column text, which is
appended to the task above it. Rows that can't be read are reported as
warnings rather than silently dropped.

This was verified against the August 2026 revision: all 427 rows parse with
sequential IDs and zero warnings, matching a reference implementation
row-for-row.

## Development

It's a static site with no build step or dependencies to install — just
serve the folder and open it:

```bash
python3 -m http.server 8080
# then open http://localhost:8080/
```

| Path | What it is |
| --- | --- |
| `index.html` | The page |
| `assets/parser.js` | PDF → task list |
| `assets/app.js` | Table, sorting, selection, PDF export |
| `assets/style.css` | Styles, including the phone card layout |
| `vendor/` | pdf.js, jsPDF, and jsPDF-AutoTable, vendored so the site is self-contained |

Deployment is GitHub Pages serving the repository root — pushing to the
default branch publishes the site.
