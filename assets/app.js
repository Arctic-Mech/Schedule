(function () {
  'use strict';

  pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';

  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('file-input');
  const chooseFileBtn = document.getElementById('choose-file-btn');
  const uploadStatus = document.getElementById('upload-status');
  const uploadScreen = document.getElementById('upload-screen');
  const resultsScreen = document.getElementById('results-screen');
  const newFileBtn = document.getElementById('new-file-btn');
  const metaCompany = document.getElementById('meta-company');
  const metaSubtitle = document.getElementById('meta-subtitle');
  const searchInput = document.getElementById('search-input');
  const selectedCountEl = document.getElementById('selected-count');
  const selectAllBtn = document.getElementById('select-all-btn');
  const clearSelectionBtn = document.getElementById('clear-selection-btn');
  const exportBtn = document.getElementById('export-btn');
  const tableBody = document.getElementById('table-body');
  const rowCountEl = document.getElementById('row-count');
  const sortSelect = document.getElementById('sort-select');
  const sortDirBtn = document.getElementById('sort-dir-btn');
  const toast = document.getElementById('toast');
  const headerCells = document.querySelectorAll('#schedule-table thead th.sortable');

  let scheduleMeta = null;
  let tasks = [];
  const selected = new Set();
  let sortKey = 'start';
  let sortDir = 1; // 1 = ascending, -1 = descending
  let filterText = '';
  let toastTimer = null;

  function showToast(message) {
    toast.textContent = message;
    toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.add('hidden'), 3200);
  }

  function parseScheduleDate(str) {
    // e.g. "Mon 12/22/25"
    const m = /(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(str || '');
    if (!m) return null;
    let year = parseInt(m[3], 10);
    if (year < 100) year += 2000;
    return new Date(year, parseInt(m[1], 10) - 1, parseInt(m[2], 10));
  }

  function parseDurationDays(str) {
    const m = /^(\d+)/.exec(str || '');
    return m ? parseInt(m[1], 10) : 0;
  }

  function loadFile(file) {
    if (!file) return;
    if (!/\.pdf$/i.test(file.name)) {
      uploadStatus.textContent = 'Please choose a PDF file.';
      uploadStatus.classList.add('error');
      return;
    }
    uploadStatus.classList.remove('error');
    uploadStatus.textContent = 'Reading “' + file.name + '”…';

    file.arrayBuffer()
      .then((buffer) => pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise)
      .then((pdfDoc) => ScheduleParser.parseSchedule(pdfDoc))
      .then((data) => {
        scheduleMeta = data.meta;
        tasks = data.tasks;
        selected.clear();
        sortKey = 'start';
        sortDir = 1;
        filterText = '';
        searchInput.value = '';
        uploadStatus.textContent = '';
        showResults();
        if (data.warnings && data.warnings.length) {
          showToast(data.warnings.length + ' row(s) could not be read and were skipped.');
        }
      })
      .catch((err) => {
        uploadStatus.classList.add('error');
        uploadStatus.textContent = err.message || 'Could not read that PDF.';
      });
  }

  function showResults() {
    uploadScreen.classList.add('hidden');
    resultsScreen.classList.remove('hidden');
    metaCompany.textContent = scheduleMeta.company || 'Schedule';
    let sub = scheduleMeta.subtitle || '';
    if (scheduleMeta.statusDate) sub += (sub ? ' — ' : '') + 'Status Date: ' + scheduleMeta.statusDate;
    metaSubtitle.textContent = sub;
    renderTable();
  }

  function getVisibleTasks() {
    let list = tasks;
    if (filterText) {
      const needle = filterText.toLowerCase();
      list = list.filter((t) => t.name.toLowerCase().includes(needle));
    }
    const sorted = list.slice().sort((a, b) => {
      let av, bv;
      if (sortKey === 'id') { av = a.id; bv = b.id; }
      else if (sortKey === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (sortKey === 'duration') { av = parseDurationDays(a.duration); bv = parseDurationDays(b.duration); }
      else if (sortKey === 'start') { av = parseScheduleDate(a.start); bv = parseScheduleDate(b.start); }
      else if (sortKey === 'finish') { av = parseScheduleDate(a.finish); bv = parseScheduleDate(b.finish); }
      if (av === null) av = 0;
      if (bv === null) bv = 0;
      if (av < bv) return -1 * sortDir;
      if (av > bv) return 1 * sortDir;
      return a.id - b.id;
    });
    return sorted;
  }

  function renderTable() {
    const visible = getVisibleTasks();
    tableBody.innerHTML = '';
    const frag = document.createDocumentFragment();

    for (const task of visible) {
      const tr = document.createElement('tr');
      tr.dataset.id = task.id;
      if (selected.has(task.id)) tr.classList.add('selected');

      const tdCheck = document.createElement('td');
      tdCheck.className = 'col-check';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = selected.has(task.id);
      checkbox.addEventListener('click', (e) => e.stopPropagation());
      checkbox.addEventListener('change', () => toggleRow(task.id));
      tdCheck.appendChild(checkbox);

      const tdId = document.createElement('td');
      tdId.className = 'col-id';
      tdId.dataset.label = 'ID';
      tdId.textContent = task.id;

      const tdName = document.createElement('td');
      tdName.className = 'col-name';
      tdName.textContent = task.name;

      const tdDuration = document.createElement('td');
      tdDuration.className = 'col-duration';
      tdDuration.dataset.label = 'Duration';
      tdDuration.textContent = task.duration;

      const tdStart = document.createElement('td');
      tdStart.className = 'col-start';
      tdStart.dataset.label = 'Start';
      tdStart.textContent = task.start;

      const tdFinish = document.createElement('td');
      tdFinish.className = 'col-finish';
      tdFinish.dataset.label = 'Finish';
      tdFinish.textContent = task.finish;

      tr.append(tdCheck, tdId, tdName, tdDuration, tdStart, tdFinish);
      tr.addEventListener('click', () => toggleRow(task.id));
      frag.appendChild(tr);
    }
    tableBody.appendChild(frag);

    rowCountEl.textContent = visible.length + ' of ' + tasks.length + ' tasks shown';
    updateSelectedCount();
    updateSortIndicators();
  }

  function toggleRow(id) {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    const tr = tableBody.querySelector('tr[data-id="' + id + '"]');
    if (tr) {
      tr.classList.toggle('selected', selected.has(id));
      const cb = tr.querySelector('input[type="checkbox"]');
      if (cb) cb.checked = selected.has(id);
    }
    updateSelectedCount();
  }

  function updateSelectedCount() {
    selectedCountEl.textContent = selected.size + ' selected';
  }

  function updateSortIndicators() {
    headerCells.forEach((th) => {
      const existing = th.querySelector('.arrow');
      if (existing) existing.remove();
      if (th.dataset.sort === sortKey) {
        const arrow = document.createElement('span');
        arrow.className = 'arrow';
        arrow.textContent = sortDir === 1 ? '▲' : '▼';
        th.appendChild(arrow);
      }
    });
    // The column headers are hidden on narrow screens, so mirror the current
    // sort into the mobile control.
    sortSelect.value = sortKey;
    sortDirBtn.textContent = sortDir === 1 ? '▲' : '▼';
  }

  function exportPdf() {
    if (!tasks.length) return;
    const visible = getVisibleTasks();
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' });

    const title = (scheduleMeta.company || 'Schedule') + ' — Reformatted Schedule';
    doc.setFontSize(14);
    doc.text(title, 40, 36);
    doc.setFontSize(10);
    doc.setTextColor(100);
    let sub = scheduleMeta.subtitle || '';
    if (scheduleMeta.statusDate) sub += (sub ? '   |   ' : '') + 'Status Date: ' + scheduleMeta.statusDate;
    sub += '   |   Sorted by ' + sortKey + ' (' + (sortDir === 1 ? 'ascending' : 'descending') + ')';
    doc.text(sub, 40, 52);
    doc.setTextColor(0);

    const rows = visible.map((t) => [t.id, t.name, t.duration, t.start, t.finish]);
    const highlightRowIndexes = new Set();
    visible.forEach((t, i) => { if (selected.has(t.id)) highlightRowIndexes.add(i); });

    doc.autoTable({
      startY: 66,
      head: [['ID', 'Task Name', 'Duration', 'Start', 'Finish']],
      body: rows,
      styles: { fontSize: 9, cellPadding: 4 },
      headStyles: { fillColor: [37, 99, 235] },
      columnStyles: {
        0: { cellWidth: 36 },
        2: { cellWidth: 60 },
        3: { cellWidth: 75 },
        4: { cellWidth: 75 },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && highlightRowIndexes.has(data.row.index)) {
          data.cell.styles.fillColor = [255, 241, 168];
        }
      },
    });

    const filenameSafe = (scheduleMeta.company || 'schedule').replace(/[^a-z0-9]+/gi, '-');
    doc.save(filenameSafe + '-reformatted.pdf');
  }

  // Upload wiring
  chooseFileBtn.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('click', (e) => {
    if (e.target === chooseFileBtn) return;
    fileInput.click();
  });
  fileInput.addEventListener('change', () => loadFile(fileInput.files[0]));

  ['dragenter', 'dragover'].forEach((evt) => {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
  });
  ['dragleave', 'drop'].forEach((evt) => {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
    });
  });
  dropzone.addEventListener('drop', (e) => {
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    loadFile(file);
  });

  newFileBtn.addEventListener('click', () => {
    tasks = [];
    selected.clear();
    fileInput.value = '';
    uploadStatus.textContent = '';
    resultsScreen.classList.add('hidden');
    uploadScreen.classList.remove('hidden');
  });

  searchInput.addEventListener('input', () => {
    filterText = searchInput.value.trim();
    renderTable();
  });

  selectAllBtn.addEventListener('click', () => {
    getVisibleTasks().forEach((t) => selected.add(t.id));
    renderTable();
  });
  clearSelectionBtn.addEventListener('click', () => {
    selected.clear();
    renderTable();
  });

  headerCells.forEach((th) => {
    th.addEventListener('click', () => {
      const key = th.dataset.sort;
      if (sortKey === key) sortDir *= -1;
      else { sortKey = key; sortDir = 1; }
      renderTable();
    });
  });

  sortSelect.addEventListener('change', () => {
    sortKey = sortSelect.value;
    sortDir = 1;
    renderTable();
  });
  sortDirBtn.addEventListener('click', () => {
    sortDir *= -1;
    renderTable();
  });

  exportBtn.addEventListener('click', exportPdf);
})();
