# Schedule Reformatter

Upload the GC's Gantt-chart schedule PDF and get back a clean, sortable,
sequential list of every task — pick rows to highlight, then export a new
PDF with your highlights baked in.

## What it does

The GC's monthly schedule export (MS Project style) is a huge multi-page
Gantt chart: task names, durations, and dates are crammed next to a wide
timeline drawing, tasks are grouped by trade/WBS outline rather than by
date, and long task names get visually clipped. This tool:

1. Parses the PDF's task table (ID, Task Name, Duration, Start, Finish) —
   ignoring the timeline drawing — into a flat list.
2. Shows it as a plain table, sorted chronologically by Start date by
   default (click any column header to re-sort).
3. Lets you check off as many rows as you want to highlight them.
4. Exports the current view (in whatever order/filter you have on screen,
   with your highlighted rows in yellow) as a new PDF.

Everything after upload runs in your browser — sorting, filtering,
highlighting, and PDF export don't touch the server again.

## Running it locally

Requirements: Python 3.9+, and [poppler-utils](https://poppler.freedesktop.org/)
(provides the `pdftotext` command the parser uses, since it correctly
recovers task names that the GC's export tool visually truncates).

```bash
# macOS
brew install poppler

# Debian/Ubuntu
sudo apt-get install poppler-utils
```

Then:

```bash
pip install -r requirements.txt
python app.py
```

Open http://localhost:5000 — drag-and-drop the PDF on desktop, or tap
"Choose File" on mobile.

## Using it from an iPhone

`python app.py` only listens on your own machine by default. To reach it
from a phone on the same Wi-Fi, either:

- Run it on a computer that stays on (or a Raspberry Pi / home server) and
  open `http://<that-computer's-LAN-IP>:5000` in Safari, or
- Deploy it somewhere reachable from anywhere (see below) and just bookmark
  the URL on your phone.

## Deploying

A `Dockerfile` is included (it installs `poppler-utils` for you) — this
runs on any host that accepts a Docker image, e.g. Render, Railway, Fly.io,
or your own server:

```bash
docker build -t schedule-reformatter .
docker run -p 5000:5000 schedule-reformatter
```

## How parsing works

`parser.py` shells out to `pdftotext -layout`, which (unlike a
coordinate-based reader) correctly reconstructs task names that the
source PDF visually clips when a name is too long for its column. Column
positions are read from the page's own header row rather than hard-coded,
and rows that wrap across multiple physical lines in the source PDF are
reassembled before the ID/Name/Duration/Start/Finish fields are extracted.
If a future month's export changes the template significantly, any rows
that can't be parsed are reported back as warnings rather than silently
dropped or corrupted.
