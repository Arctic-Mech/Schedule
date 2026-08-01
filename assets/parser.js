/**
 * Parses a Skyward/MS-Project style Gantt schedule PDF into a flat task list,
 * entirely in the browser via pdf.js.
 *
 * The source PDF puts a narrow task table on the left and a very wide Gantt
 * timeline on the right. pdf.js hands back each text run with its position, so
 * rather than guessing at the layout we:
 *
 *   1. read the real column x-positions off the page's own header row, and
 *   2. find where the timeline starts, and ignore everything to its right
 *      (month labels, weekday ruler, and the date labels drawn on the bars).
 *
 * Each task row then arrives as a tidy cluster of text runs sharing a y
 * position. A task name too long for its column is still returned complete by
 * pdf.js even though the PDF visually clips it, and a name the export wrapped
 * onto a second line shows up as a follow-on cluster holding only name-column
 * text, which is appended to the task above it.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ScheduleParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Rows sit ~16pt apart, so a 3pt tolerance safely groups the runs of one row
  // (an ID is often typeset a fraction of a point off from the rest of its row)
  // without ever merging two adjacent rows.
  const ROW_Y_TOLERANCE = 3;
  const COLUMN_X_TOLERANCE = 8;

  const DURATION_RE = /^\d+\s*days?$/i;
  const DATE_RE = /^\w{3}\s+\d{1,2}\/\d{1,2}\/\d{2,4}$/;
  const ID_RE = /^\d+$/;
  const STATUS_DATE_RE = /Status Date:\s*(\S+)/;
  const BOILERPLATE_RE = /^(Skyward Construction|Page \d+)/;

  function itemsOf(textContent) {
    return textContent.items
      .map(function (it) {
        return { str: it.str.trim(), x: it.transform[4], y: it.transform[5] };
      })
      .filter(function (it) { return it.str.length > 0; });
  }

  /** Group text runs into visual rows, top of page first. */
  function clusterRows(items) {
    const sorted = items.slice().sort(function (a, b) { return b.y - a.y; });
    const rows = [];
    for (const it of sorted) {
      const last = rows[rows.length - 1];
      if (last && Math.abs(last.y - it.y) <= ROW_Y_TOLERANCE) {
        last.items.push(it);
      } else {
        rows.push({ y: it.y, items: [it] });
      }
    }
    for (const row of rows) {
      row.items.sort(function (a, b) { return a.x - b.x; });
    }
    return rows;
  }

  /** Read the ID / Task Name / Duration / Start / Finish x-positions off a page. */
  function findColumns(rows) {
    for (const row of rows) {
      const at = {};
      for (const it of row.items) {
        if (it.str === 'ID') at.id = it.x;
        else if (it.str === 'Task Name') at.name = it.x;
        else if (it.str === 'Duration') at.duration = it.x;
        else if (it.str === 'Start') at.start = it.x;
        else if (it.str === 'Finish') at.finish = it.x;
      }
      if (at.id !== undefined && at.name !== undefined && at.duration !== undefined &&
          at.start !== undefined && at.finish !== undefined) {
        return { columns: at, headerY: row.y };
      }
    }
    return null;
  }

  /**
   * Where the Gantt timeline begins. Everything at or right of this belongs to
   * the chart, not the table. Derived from the leftmost run that sits clear of
   * the Finish column (the weekday ruler, which every page repeats).
   */
  function findTimelineStart(items, columns) {
    const clearOfFinish = columns.finish + 20;
    let leftmost = Infinity;
    for (const it of items) {
      if (it.x > clearOfFinish && it.x < leftmost) leftmost = it.x;
    }
    return leftmost === Infinity ? columns.finish + 36 : leftmost - 1;
  }

  function classifyRow(row, columns) {
    const near = function (x, col) { return Math.abs(x - col) <= COLUMN_X_TOLERANCE; };
    const out = { id: null, nameParts: [], duration: null, start: null, finish: null };

    for (const it of row.items) {
      if (it.x < columns.name - 4) {
        if (ID_RE.test(it.str)) out.id = parseInt(it.str, 10);
      } else if (it.x < columns.duration - 4) {
        out.nameParts.push(it.str);
      } else if (near(it.x, columns.duration) && DURATION_RE.test(it.str)) {
        out.duration = it.str.replace(/\s+/g, ' ');
      } else if (near(it.x, columns.start) && DATE_RE.test(it.str)) {
        out.start = it.str;
      } else if (near(it.x, columns.finish) && DATE_RE.test(it.str)) {
        out.finish = it.str;
      }
    }
    return out;
  }

  function extractMeta(rows, headerY) {
    const meta = { company: '', subtitle: '', statusDate: '' };
    const above = [];

    for (const row of rows) {
      if (row.y <= headerY + 5) continue;
      for (const it of row.items) {
        const m = STATUS_DATE_RE.exec(it.str);
        if (m) {
          meta.statusDate = m[1];
          const before = it.str.split('Status Date:')[0].trim();
          if (before) above.push({ y: row.y, str: before });
        } else {
          above.push({ y: row.y, str: it.str });
        }
      }
    }

    above.sort(function (a, b) { return b.y - a.y; });
    if (above[0]) meta.company = above[0].str;
    if (above[1]) meta.subtitle = above[1].str;
    return meta;
  }

  /**
   * @param pdfDoc a pdf.js PDFDocumentProxy
   * @returns {Promise<{meta: object, tasks: Array, warnings: Array<string>}>}
   */
  async function parseSchedule(pdfDoc) {
    const tasks = [];
    const warnings = [];
    let meta = null;

    for (let pageNo = 1; pageNo <= pdfDoc.numPages; pageNo++) {
      const page = await pdfDoc.getPage(pageNo);
      const allItems = itemsOf(await page.getTextContent());

      const header = findColumns(clusterRows(allItems));
      if (!header) {
        warnings.push('Page ' + pageNo + ': no schedule table header found; page skipped.');
        continue;
      }
      const columns = header.columns;

      if (!meta) {
        meta = extractMeta(clusterRows(allItems), header.headerY);
      }

      const timelineStart = findTimelineStart(allItems, columns);
      const tableItems = allItems.filter(function (it) {
        return it.x < timelineStart && !BOILERPLATE_RE.test(it.str);
      });

      for (const row of clusterRows(tableItems)) {
        if (row.y >= header.headerY - ROW_Y_TOLERANCE) continue; // header and above

        const parsed = classifyRow(row, columns);
        const hasData = parsed.duration && parsed.start && parsed.finish;

        if (parsed.id !== null && hasData) {
          tasks.push({
            id: parsed.id,
            name: parsed.nameParts.join(' '),
            duration: parsed.duration,
            start: parsed.start,
            finish: parsed.finish,
          });
        } else if (parsed.id === null && !parsed.duration && !parsed.start &&
                   !parsed.finish && parsed.nameParts.length && tasks.length) {
          // A task name the export wrapped onto its own line.
          const previous = tasks[tasks.length - 1];
          previous.name = (previous.name + ' ' + parsed.nameParts.join(' ')).trim();
        } else if (parsed.id !== null && !hasData) {
          warnings.push('Row ' + parsed.id + ' on page ' + pageNo + ' was incomplete and skipped.');
        }
      }
    }

    if (!tasks.length) {
      throw new Error(
        "No schedule rows were found in this PDF. It doesn't look like the " +
        'Gantt-chart schedule export this tool reads.');
    }

    return { meta: meta || { company: 'Schedule', subtitle: '', statusDate: '' }, tasks: tasks, warnings: warnings };
  }

  return { parseSchedule: parseSchedule };
});
