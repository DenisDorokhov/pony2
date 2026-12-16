'use strict';

{
  const jobs = [];
  const levels = ['INFO', 'WARN', 'ERROR'];
  const messages = {
    COMPLETE: 'Scan job completed.',
    FAILED: 'Unexpected error occurred when performing scan job.',
    INTERRUPTED: 'Scan job has been interrupted.',
    STARTED: 'Scan job started.'
  };
  let scanPage = 0;
  let scanPanel;

  function status(value, text = value) {
    const node = el('span', 'discovery-state', text);
    node.dataset.value = value;
    return node;
  }

  function requestState() {
    if (previewState === 'loading') return div('discovery-loading', icon('arrow-clockwise'), 'Loading…');
    if (previewState === 'error') return div('admin-error', 'Operation failed!');
    return null;
  }

  function pagination(page, total, load) {
    const prev = tool('chevron-left', 'Previous', () => load(page - 1));
    const next = tool('chevron-right', 'Next', () => load(page + 1));
    prev.disabled = previewState !== 'ready' || page === 0;
    next.disabled = previewState !== 'ready' || page + 1 >= total;
    return div('discovery-pages', prev, requestState() ?? 'Page ' + (page + 1) + ' of ' + total, next);
  }

  function loadJobs() {
    if (jobs.length) return;
    const history = ['COMPLETE', 'FAILED', 'INTERRUPTED', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE'];
    history.forEach((state, index) => {
      const prefix = '2026-05-' + String(14 - index).padStart(2, '0') + ' 18:40:';
      jobs.push({
        start: prefix + '00', end: prefix + (state === 'FAILED' ? '06' : '17'), state, folders: [...adminConfig.folders],
        failedFile: index === 3 ? '/music/Imports/Unrecognized.mp3' : null,
        updates: index === 4 ? 'created 2 albums, created 21 songs' : 'none'
      });
    });
  }

  function jobLevel(job) {
    if (job.state === 'FAILED') return 'ERROR';
    if (job.state === 'INTERRUPTED' || job.failedFile) return 'WARN';
    return 'INFO';
  }

  function exception(job) {
    return job.state === 'FAILED' ? el('pre', 'scan-exception',
      'java.nio.file.AccessDeniedException: ' + job.folders[0] + '/Imports\n    at java.nio.file.Files.newDirectoryStream(Files.java:482)') : null;
  }

  window.showScanJob = function(index = 0) {
    loadJobs();
    const job = jobs[index] || jobs[0];
    const fields = el('dl', 'scan-details');
    const add = (name, ...values) => fields.append(el('dt', '', name), el('dd', '', ...values));
    add('Created:', job.start);
    if (job.end) add('Updated:', job.end);
    add('Status:', status(job.state));
    add('Target folders:', ...job.folders.map(path => div('', path)));
    const level = jobLevel(job);
    add('Log message:', status(level, '[' + level + ']'), ' ', messages[job.state], exception(job));
    if (job.state === 'COMPLETE') {
      if (job.failedFile) add('Failed files:', job.failedFile);
      add('Processed audio files:', tracks.length.toLocaleString('en'));
      add('Updates:', job.updates);
      add('Counts:', [count(artists.length, 'artist'), count(albums.length, 'album'), count(tracks.length, 'song'),
        count(new Set(albums.map(a => a.artwork).filter(Boolean)).size, 'artwork'),
        count(new Set(artists.flatMap(a => a.genres)).size, 'genre')].join(', '));
      const seconds = tracks.reduce((total, track) => total + track.duration, 0);
      add('Duration:', Math.floor(seconds / 86400) + 'd ' + Math.floor(seconds / 3600 % 24) + 'h ' + Math.floor(seconds / 60 % 60) + 'm ' + seconds % 60 + 's');
      add('Audio files size:', '84.2 GB');
    }
    adminDialog('Scan Job', requestState() ?? fields, () => showScanning());
  };

  function scanTable() {
    const columns = ['Start Date', 'Update Date', 'Status', 'Last Message', ''];
    const header = el('thead', '', el('tr', '', ...columns.map(text => el('th', '', text))));
    const rows = el('tbody', '');
    for (let i = 0; i < 5; i++) {
      const index = scanPage * 5 + i;
      const job = previewState === 'ready' ? jobs[index] : null;
      if (!job) {
        rows.append(el('tr', '', ...columns.map(() => el('td', ''))));
        continue;
      }
      const details = tool('file-text', 'Details', () => showScanJob(index));
      details.disabled = !['COMPLETE', 'FAILED'].includes(job.state);
      const message = el('td', 'scan-message', messages[job.state]);
      message.title = message.textContent;
      rows.append(el('tr', '', el('td', '', job.start), el('td', '', job.end), el('td', '', status(job.state)), message, el('td', '', details)));
    }
    return el('table', 'admin-table scan-table', header, rows);
  }

  function renderScan() {
    const job = jobs[0];
    const progress = div('');
    progress.style.width = (job.progress || 0) + '%';
    let text = 'Inactive';
    if (job.state === 'STARTED') {
      const done = Math.floor(job.progress * tracks.length / 100);
      text = job.progress ? 'Importing songs · ' + job.progress + '% (' + done.toLocaleString('en') + ' of ' + count(tracks.length, 'file') + ' processed)' : 'Searching for song files…';
    }
    if (previewState === 'loading') text = 'Starting…';
    if (previewState === 'error') text = 'Could not start scan job';
    const start = button('action primary', 'Re-Scan', startScan, 'Re-Scan');
    start.disabled = adminConfig.scanning || previewState !== 'ready';
    scanPanel.replaceChildren(
      div('discovery-summary', el('strong', '', 'Status'), el('span', '', text), el('strong', '', 'Progress'), div('discovery-progress', progress)),
      div('admin-toolbar discovery-controls', start), scanTable(),
      pagination(scanPage, Math.ceil(jobs.length / 5), page => { scanPage = page; renderScan(); }));
  }

  function startScan() {
    if (adminConfig.scanning || previewState !== 'ready') return;
    if (adminConfig.discoveryRunning && !window.confirm('Starting a scan will stop current discovery process. Do you want to continue?')) return;
    adminConfig.discoveryRunning = false;
    adminConfig.scanning = true;
    updateScanButton();
    scanPage = 0;
    const job = { start: new Date().toLocaleString('sv-SE'), folders: [...adminConfig.folders], state: 'STARTED', progress: 0 };
    jobs.unshift(job);
    renderScan();
    const timer = setInterval(() => {
      job.progress += 10;
      if (job.progress === 100) {
        clearInterval(timer);
        Object.assign(job, { state: 'COMPLETE', progress: 0, end: new Date().toLocaleString('sv-SE'), updates: 'none' });
        adminConfig.scanning = false;
        updateScanButton();
      }
      if (!dialog.open || !scanPanel.isConnected) return;
      renderScan();
      if (job.state === 'COMPLETE' && adminConfig.discovery) showDiscovery(null, () => showScanning());
    }, 500);
  }

  window.showScanning = function(start = false) {
    loadJobs();
    scanPanel = div('scan-panel');
    renderScan();
    adminDialog('Scanning', scanPanel, null, 'scan-dialog');
    if (start === true) startScan();
  };

  window.showLog = function() {
    loadJobs();
    const records = [];
    for (const job of jobs) {
      if (job.end) records.push([job.end, jobLevel(job), messages[job.state], exception(job)]);
      if (job.failedFile) records.push([job.end, 'WARN', 'Could not read audio file ' + job.failedFile]);
      if (job.state === 'COMPLETE') {
        records.push([job.end, 'INFO', 'Updated artist genres.'], [job.end, 'INFO', 'Finished importing ' + count(tracks.length, 'song') + '.']);
      }
      records.push([job.start, 'INFO', 'Searching for songs in ' + job.folders.join(', ') + '.'], [job.start, 'INFO', messages.STARTED]);
    }
    let minimum = 'INFO';
    const level = choose('Minimum level', levels.map(item => [item, item]), minimum, value => {
      minimum = value;
      load(0);
    });
    const body = div('scan-log');
    function load(page) {
      const filtered = records.filter(record => levels.indexOf(record[1]) >= levels.indexOf(minimum));
      const rows = el('tbody', '');
      if (previewState === 'ready') {
        for (const [date, severity, text, trace] of filtered.slice(page * 30, (page + 1) * 30)) {
          rows.append(el('tr', '', el('td', '', date), el('td', '', status(severity)), el('td', '', text, trace)));
        }
      }
      body.replaceChildren(div('admin-toolbar', level), div('scan-log-scroll', el('table', 'admin-table', rows)),
        pagination(page, Math.ceil(filtered.length / 30), load));
    }
    load(0);
    adminDialog('Log', body, null, 'scan-dialog');
  };

  const overrides = new Map();

  function editMetadata(item, title, field, property, options) {
    const saved = overrides.get(item);
    const original = saved ? saved.original : item[property];
    const discovered = el('input', '');
    discovered.disabled = true;
    discovered.value = options.find(([key]) => key === original)?.[1] ?? '-';
    const override = el('select', '');
    override.name = 'override';
    override.add(new Option('None (use discovery)', ''));
    for (const [key, name] of options) override.add(new Option(name, key));
    override.value = saved?.value ?? '';
    const reset = button('action', 'Reset', () => { override.value = ''; }, 'Reset');
    const cancel = button('action', 'Cancel', () => dialog.close(), 'Cancel');
    const save = el('button', 'action primary', 'Save');
    save.disabled = previewState !== 'ready' || !adminConfig.discovery;
    const form = el('form', 'scan-editor',
      requestState() ?? div('scan-fields',
        el('label', 'admin-field', 'Discovered ' + field + ':', discovered),
        div('admin-row', el('label', 'admin-field', 'Override ' + field + ':', override), reset)),
      div('admin-actions', cancel, save));
    form.onsubmit = event => {
      event.preventDefault();
      if (save.disabled) return;
      if (override.value) overrides.set(item, { original, value: override.value });
      else overrides.delete(item);
      item[property] = override.value === 'Unknown' ? null : override.value || original;
      dialog.close();
      render();
    };
    adminDialog(title, form, null, 'scan-editor-dialog');
  }

  window.showAlbumEdit = function(id) {
    const album = albums[id];
    const title = albumName(id) + (album.year ? ' (' + album.year + ')' : '');
    const types = ['LP', 'EP', 'Single', 'Live', 'Compilation', 'Unknown'];
    editMetadata(album, title, 'Release Type', 'releaseType', types.map(type => [type, type.toUpperCase()]));
  };

  window.showArtistEdit = function(id) {
    const codes = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW';
    const names = new Intl.DisplayNames('en', { type: 'region' });
    const aliases = { GB: 'UK', US: 'USA', SU: 'Soviet Union', TR: 'Turkey' };
    const options = codes.split(' ').map(code => {
      const country = code === 'SU' ? aliases.SU : names.of(code);
      return [country, (aliases[code] || country) + ' (' + code + ')'];
    }).sort((a, b) => a[1].localeCompare(b[1], 'en'));
    editMetadata(artists[id], artists[id].name, 'Country Code', 'country', options);
  };
}
