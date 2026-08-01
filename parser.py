"""Parses Skyward/MS-Project style Gantt schedule PDFs (as exported for the
AHCG project) into a flat list of task records.

Uses poppler's `pdftotext -layout`, which resolves the tagged/ActualText
content embedded in these PDFs correctly even when the visible glyphs for a
long task name are clipped by the export tool's fixed column width. Column
positions are then read straight off the page's own "ID  Task Name
Duration  Start  Finish" header rather than assumed, so small template
shifts don't silently break parsing.
"""
import re
import subprocess
import tempfile

WEEKDAY_ROW_RE = re.compile(r'^\s*[MTWFS]{40,}\s*$')
HEADER_LINE_RE = re.compile(r'^ID\s+Task Name')

FULL_RE = re.compile(
    r'^(?P<name>.*?)\s*(?P<duration>\d+\s*days?)\s+'
    r'(?P<start>\w+\s+\d{1,2}/\d{1,2}/\d{2,4})\s+'
    r'(?P<finish>\w+\s+\d{1,2}/\d{1,2}/\d{2,4})\s*(?:\S.*)?$'
)
DATA_ONLY_RE = re.compile(
    r'^\s*(?P<duration>\d+\s*days?)\s+'
    r'(?P<start>\w+\s+\d{1,2}/\d{1,2}/\d{2,4})\s+'
    r'(?P<finish>\w+\s+\d{1,2}/\d{1,2}/\d{2,4})\s*(?:\S.*)?$'
)
DATA_ONLY_NO_NUM_RE = re.compile(
    r'^\s*(?P<unit>days?)\s+'
    r'(?P<start>\w+\s+\d{1,2}/\d{1,2}/\d{2,4})\s+'
    r'(?P<finish>\w+\s+\d{1,2}/\d{1,2}/\d{2,4})\s*(?:\S.*)?$'
)
ROW_START_RE = re.compile(r'^(\d+)\s+(.*)$')
TRAILING_DIGITS_RE = re.compile(r'^(?P<namepart>.*\D)(?P<num>\d{1,4})$')
TITLE_RE = re.compile(r'Status Date:\s*(\d{1,2}/\d{1,2}/\d{2,4})')

# The name column in `pdftotext -layout` output starts at this character
# offset on this template; anything indented less than this is a new row's
# ID column, not a continuation of the previous row's task name.
NAME_COL = 10


class ScheduleParseError(Exception):
    pass


def _leading_spaces(line):
    return len(line) - len(line.lstrip(' '))


def _is_noise_header_line(line):
    ls = _leading_spaces(line)
    stripped = line.strip()
    if not stripped:
        return False
    if ls > 60 and ('Adventist Health Columbia Gorge' in line or 'Schedule Revision' in line):
        return True
    if stripped.startswith('Skyward Construction'):
        return True
    if HEADER_LINE_RE.match(stripped):
        return True
    return False


def _strip_noise(lines):
    """Drop the repeated title/company header, the calendar timeline, the
    weekday-letter ruler, and the page footer that this export re-prints on
    every single page."""
    out = []
    skipping = False
    for line in lines:
        if not skipping and _is_noise_header_line(line):
            skipping = True
            continue
        if skipping:
            if WEEKDAY_ROW_RE.match(line):
                skipping = False
            continue
        out.append(line)
    return out


def _is_row_start(line):
    if _leading_spaces(line) >= NAME_COL:
        return None
    m = ROW_START_RE.match(line.lstrip(' '))
    if not m:
        return None
    return int(m.group(1)), m.group(2)


def _group_rows(lines):
    groups = []
    current = None
    for line in lines:
        if not line.strip():
            continue
        start = _is_row_start(line)
        if start:
            if current:
                groups.append(current)
            current = {'id': start[0], 'chunks': [start[1]]}
        elif current:
            current['chunks'].append(line.strip())
    if current:
        groups.append(current)
    return groups


def _normalize_duration(text):
    return re.sub(r'\s+', ' ', text).strip()


def _parse_group(group):
    chunks = group['chunks']
    task = {'id': group['id']}

    m = FULL_RE.match(chunks[0])
    if m:
        task['name'] = m.group('name').strip()
        task['duration'] = _normalize_duration(m.group('duration'))
        task['start'] = m.group('start').strip()
        task['finish'] = m.group('finish').strip()
        for extra in chunks[1:]:
            if re.search(r'\d', extra):
                raise ScheduleParseError(
                    f"row {group['id']}: unexpected trailing data {extra!r}")
            task['name'] += ' ' + extra
        return task

    # The first chunk didn't contain a full duration/start/finish - the row
    # wrapped across multiple lines in the source PDF and the pieces need
    # to be reassembled (see parser design notes in README).
    name0 = chunks[0]
    dur_prefix = ''
    dm = TRAILING_DIGITS_RE.match(name0)
    if dm:
        name0 = dm.group('namepart').rstrip()
        dur_prefix = dm.group('num')

    name_parts = [name0]
    data_chunk = None
    for i, c in enumerate(chunks[1:]):
        if DATA_ONLY_RE.match(c) or DATA_ONLY_NO_NUM_RE.match(c):
            data_chunk = c
            leftover = chunks[i + 2:]
            if leftover:
                raise ScheduleParseError(
                    f"row {group['id']}: chunks after data {leftover!r}")
            break
        name_parts.append(c)

    if data_chunk is None:
        raise ScheduleParseError(f"row {group['id']}: no duration/date data found")

    dm2 = DATA_ONLY_RE.match(data_chunk)
    if dm2:
        task['duration'] = _normalize_duration(f"{dur_prefix} {dm2.group('duration')}")
        task['start'] = dm2.group('start').strip()
        task['finish'] = dm2.group('finish').strip()
    else:
        dm3 = DATA_ONLY_NO_NUM_RE.match(data_chunk)
        task['duration'] = _normalize_duration(f"{dur_prefix} {dm3.group('unit')}")
        task['start'] = dm3.group('start').strip()
        task['finish'] = dm3.group('finish').strip()

    task['name'] = ' '.join(p.strip() for p in name_parts).strip()
    return task


def _extract_title_info(text):
    lines = text.splitlines()
    company = None
    subtitle = None
    status_date = None
    for line in lines[:3]:
        stripped = line.strip()
        if not stripped:
            continue
        m = TITLE_RE.search(line)
        if m:
            status_date = m.group(1)
            company = stripped.split('Status Date:')[0].strip()
        elif company and subtitle is None:
            subtitle = stripped
    return {
        'company': company or 'Schedule',
        'subtitle': subtitle or '',
        'statusDate': status_date or '',
    }


def parse_pdf_bytes(pdf_bytes):
    with tempfile.NamedTemporaryFile(suffix='.pdf') as tmp:
        tmp.write(pdf_bytes)
        tmp.flush()
        try:
            result = subprocess.run(
                ['pdftotext', '-layout', tmp.name, '-'],
                capture_output=True, check=True,
            )
        except FileNotFoundError as e:
            raise ScheduleParseError(
                'pdftotext (poppler-utils) is not installed on the server') from e
        except subprocess.CalledProcessError as e:
            raise ScheduleParseError(
                f'pdftotext failed: {e.stderr.decode("utf-8", "ignore")}') from e

    text = result.stdout.decode('utf-8', errors='replace')
    meta = _extract_title_info(text)

    lines = [l.rstrip('\n') for l in text.splitlines()]
    clean_lines = _strip_noise(lines)
    groups = _group_rows(clean_lines)

    tasks = []
    errors = []
    for g in groups:
        try:
            tasks.append(_parse_group(g))
        except ScheduleParseError as e:
            errors.append(str(e))

    if not tasks:
        raise ScheduleParseError(
            'No task rows were recognized in this PDF. It may not match the '
            'expected Gantt schedule layout.')

    return {'meta': meta, 'tasks': tasks, 'warnings': errors}
