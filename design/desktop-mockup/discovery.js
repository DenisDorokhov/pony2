'use strict';

const { showDiscovery, showDiscoveryJob, showDiscoveryTasks, showDiscoveryTask } = (() => {
  const types = ['SPOTIFY_ARTIST_DATA', 'SPOTIFY_TOP_TRACKS', 'MUSICBRAINZ_ALBUM_DATA', 'MUSICBRAINZ_ARTIST_DATA',
    'ARTIST_AVATAR_IMAGE', 'ARTIST_BIO_IMAGE', 'ARTIST_BIO_IMAGE_FACES'];
  const date = value => value ? new Date(value).toISOString().slice(0, 19).replace('T', ' ') : '—';
  let jobs;
  let refresh;

  function createJob(scope, status, start, cache = true) {
    const album = scope?.album;
    const artist = albums[album]?.artist ?? scope?.artist;
    const type = album != null ? 'ALBUM' : artist != null ? 'ARTIST' : 'FULL';
    const tasks = [];
    function add(id, type, record) {
      const index = tasks.length;
      const duration = 1 + index % 4;
      const missing = (type === 'MUSICBRAINZ_ALBUM_DATA' && !albums[record].releaseType) ||
        (type === 'SPOTIFY_ARTIST_DATA' && !artists[id].spotifyArtistId) ||
        (type === 'ARTIST_AVATAR_IMAGE' && !artists[id].avatar) ||
        (type.startsWith('ARTIST_BIO_IMAGE') && !artists[id].biographyArtwork);
      tasks.push({ artist: id, album: record, type, cache, start: start + Math.max(0, 19000 - index * 250),
        status: 'COMPLETE', missing, duration });
    }
    if (album != null) add(artist, 'MUSICBRAINZ_ALBUM_DATA', album);
    else {
      for (const id of artist != null ? [artist] : artists.keys()) {
        for (const key of types) if (key !== 'MUSICBRAINZ_ALBUM_DATA') add(id, key);
        for (const record of artists[id].albums) add(id, 'MUSICBRAINZ_ALBUM_DATA', record);
      }
    }
    const job = { artist, album, type, tasks, start, status, end: start + 25000 };
    finish(job, status, job.end);
    return job;
  }

  function finish(job, status, end) {
    job.status = status;
    job.end = end;
    const failed = status === 'FAILED' || status === 'MODERATE';
    if (failed || status === 'INTERRUPTED') job.tasks[0].status = failed ? 'FAILED' : 'INTERRUPTED';
    job.message = status === 'INTERRUPTED' ? 'Discovery interrupted by a new library scan.' :
      status === 'FAILED' ? 'Discovery failed. Metadata service unavailable.' :
      status === 'MODERATE' ? 'Discovery finished with one failed task.' :
      'Discovery completed. ' + count(job.tasks.length, 'task') + ' processed.';
  }

  // Build local history only after the catalog and desktop helpers have loaded.
  function history() {
    if (!jobs) {
      const samples = [[null, 'COMPLETE'], [{ artist: 0 }, 'MODERATE'], [{ album: 2 }, 'FAILED'],
        [{ artist: 1 }, 'INTERRUPTED'], [{ album: 0 }, 'COMPLETE'], [{ artist: 24 }, 'COMPLETE']];
      jobs = samples.map(([scope, status], index) => createJob(scope, status, Date.UTC(2026, 4, 14 - index, 18, 41)));
    }
    return jobs;
  }

  function state(value) {
    const span = el('span', 'discovery-state', value);
    span.dataset.value = value;
    return span;
  }

  function status(item) {
    const span = state(item.status);
    if (item.missing && item.status === 'COMPLETE') {
      const warning = icon('exclamation-triangle-fill');
      warning.title = 'No result';
      span.append(warning);
    }
    return span;
  }

  function target(item) {
    if (item.type === 'FULL') return 'Full library';
    const artist = artists[item.artist].name;
    const links = el('span', 'discovery-target', button('', artist, () => showArtist(item.artist), artist));
    if (item.album != null) {
      const year = albums[item.album].year;
      const name = albumName(item.album) + (year ? ' (' + year + ')' : '');
      links.append(' – ', button('', name, () => showArtist(item.artist, item.album), name));
    }
    links.title = links.textContent;
    return links;
  }

  function list(headers, records, page, size, change, row) {
    const table = el('table', 'admin-table', el('thead', '', el('tr', '', ...headers.map(name => el('th', '', name)))));
    const body = el('tbody', '');
    const ready = previewState === 'ready';
    if (ready) {
      for (const entry of records.slice(page * size, (page + 1) * size)) {
        const cells = row(entry);
        body.append(el('tr', '', ...cells.map(value => el('td', '', value))));
      }
    }
    if (size === 5) {
      for (let i = ready ? records.length - page * size : 0; i < size; i++) {
        body.append(el('tr', '', ...headers.map(() => el('td', ''))));
      }
    }
    table.append(body);
    const pages = Math.ceil(records.length / size);
    const previous = tool('chevron-left', 'Previous', () => change(page - 1));
    const next = tool('chevron-right', 'Next', () => change(page + 1));
    previous.disabled = !ready || !page;
    next.disabled = !ready || page + 1 >= pages;
    const text = !ready ? requestState() : pages ? 'Page ' + (page + 1) + ' of ' + pages : 'No tasks found';
    return div('discovery-list', div(size === 5 ? 'discovery-jobs' : 'discovery-tasks', table),
      div('discovery-pages', previous, text, next));
  }

  function requestState() {
    return previewState === 'loading' ? div('discovery-loading', icon('arrow-clockwise'), 'Loading…') :
      div('admin-error', 'Could not load discovery data.');
  }

  function panel(title, body, back, redraw, wide = false) {
    adminDialog(title, body, back, wide ? 'discovery-wide' : '');
    refresh = () => {
      if (body.isConnected && dialog.open) redraw();
    };
  }

  function start(scope, back) {
    const cache = !scope || window.confirm('Use cached data for this discovery? Click OK to use the cache, or Cancel to run without it.');
    const job = createJob(scope, 'COMPLETE', Date.now(), cache);
    job.status = 'STARTING';
    job.message = 'Starting discovery…';
    job.end = null;
    job.progress = 0;
    for (const task of job.tasks) {
      task.status = 'STARTED';
      task.start = job.start;
      task.duration = 0;
    }
    history().unshift(job);
    adminConfig.discoveryRunning = true;
    updateScanButton();
    showDiscovery(null, back);
    const timer = setInterval(() => {
      job.progress++;
      const done = job.progress >= 10 || !adminConfig.discoveryRunning;
      job.status = 'STARTED';
      job.message = job.progress === 1 && job.type === 'FULL' ? 'Planning…' : 'Processing discovery tasks…';
      job.tasks.forEach((task, index) => {
        if (task.status !== 'STARTED') return;
        task.duration = Math.floor((Date.now() - task.start) / 1000);
        if (!adminConfig.discoveryRunning) task.status = 'INTERRUPTED';
        else if (index < Math.floor(job.tasks.length * job.progress / 10)) task.status = 'COMPLETE';
      });
      if (done) {
        clearInterval(timer);
        finish(job, adminConfig.discoveryRunning ? 'COMPLETE' : 'INTERRUPTED', Date.now());
        adminConfig.discoveryRunning = false;
        updateScanButton();
      }
      refresh?.();
    }, 750);
  }

  function launch(text, scope, back) {
    if (!adminConfig.discovery) return null;
    const control = button('action primary', text, () => start(scope, back), text);
    control.disabled = adminConfig.discoveryRunning || adminConfig.scanning || previewState !== 'ready';
    return control;
  }

  function showDiscovery(scope = null, back = null, page = 0) {
    if (scope) return showDiscoveryTasks(scope, back);
    const records = history();
    const job = records[0];
    const running = adminConfig.discoveryRunning;
    const render = () => showDiscovery(null, back, page);
    const total = job.tasks.length;
    const processed = job.tasks.filter(task => task.status === 'COMPLETE').length;
    const percent = Math.floor(processed * 100 / total);
    const phase = previewState === 'loading' ? 'Starting…' : previewState === 'error' ? 'Could not load discovery status' :
      !running ? 'Inactive' : job.progress === 0 ? 'Starting…' :
      job.progress === 1 && job.type === 'FULL' ? 'Planning…' :
      'Processing ' + job.type.toLowerCase() + ' discovery tasks · ' + percent + '% (' + processed + ' of ' + total + ' processed)';
    const waiting = running && (!processed || job.progress === 1 && job.type === 'FULL');
    const bar = div(waiting ? 'discovery-indeterminate' : '');
    bar.style.width = (waiting ? 100 : running ? percent : 0) + '%';
    const summary = div('discovery-summary', el('strong', '', 'Status'), div('', phase),
      el('strong', '', 'Progress'), div('discovery-progress', bar));
    const controls = div('admin-toolbar discovery-controls', launch('Full Discovery', null, back),
      button('action', 'All Tasks', () => showDiscoveryTasks(null, render), 'All Tasks'));
    const table = list(['Start Date', 'Update Date', 'Type', 'Status', 'Last Message', ''], records, page, 5,
      next => showDiscovery(null, back, next), entry => {
        const message = div('discovery-message', entry.message);
        message.title = entry.message;
        return [date(entry.start), date(entry.end), state(entry.type), status(entry), message,
          tool('file-text', 'Details', () => showDiscoveryJob(records.indexOf(entry), render))];
      });
    panel('Discovery', div('', summary, controls, table), back, render, true);
  }

  function fields(...pairs) {
    return div('discovery-fields', ...pairs.filter(Boolean).map(([name, value]) => div('admin-field', el('strong', '', name), div('', value))));
  }

  function showDiscoveryJob(index = 0, back = () => showDiscovery()) {
    const job = history()[index];
    const render = () => showDiscoveryJob(index, back);
    const level = job.status === 'FAILED' ? 'ERROR' : ['MODERATE', 'INTERRUPTED'].includes(job.status) ? 'WARN' : 'INFO';
    const log = state(level);
    log.textContent = '[' + level + ']';
    const details = button('action', 'Details', () => showDiscoveryTasks({ job: index }, render), 'Details');
    const body = previewState !== 'ready' ? requestState() : fields(
      ['Created', date(job.start)], job.end && ['Updated', date(job.end)], ['Type', state(job.type)], ['Status', status(job)],
      ['Tasks', div('admin-row', String(job.tasks.length), details)], ['Target', target(job)],
      ['Log message', div('', log, ' ', job.message, level === 'ERROR' ? el('pre', 'discovery-exception', 'java.net.SocketTimeoutException: Read timed out') : null)]);
    panel('Discovery Job', body, back, render);
  }

  function showDiscoveryTasks(scope = null, back = null) {
    const job = scope?.job != null ? history()[scope.job] : null;
    const title = job ? 'Job' : scope?.album != null ? 'Album' : scope?.artist != null ? 'Artist' : 'All';
    const jobScope = !job ? scope : job.type === 'FULL' ? null : job;
    let page = 0;
    let result = '';
    let type = '';
    let scroll = 0;
    function render() {
      const records = job ? job.tasks : history().flatMap(item => item.tasks);
      const tasks = records.filter(task => (scope?.artist == null || scope.artist === task.artist) &&
        (scope?.album == null || scope.album === task.album) && (!type || type === task.type) &&
        (!result || (result === 'failed' ? task.status === 'FAILED' : task.status === 'COMPLETE' && task.missing)));
      const filters = div('admin-toolbar discovery-filters',
        div('admin-row', 'Result', choose('Result', [['', 'All'], ['failed', 'Failed'], ['missing', 'No result']], result, value => {
          result = value;
          changePage(0);
        })),
        div('admin-row', 'Type', choose('Type', [['', 'All'], ...types.map(key => [key, key])], type, value => {
          type = value;
          changePage(0);
        })),
        scope ? button('action', 'All Tasks', () => showDiscoveryTasks(null, render), 'All Tasks') : null,
        launch('Start Discovery', jobScope, null));
      const table = list(['Target', 'Started', 'Duration', 'Status', 'Type', ''], tasks, page, 30, changePage, task => [
        target(task), date(task.start), task.duration + 's', status(task), state(task.type),
        tool('file-text', 'Details', () => showDiscoveryTask(task, null, render))
      ]);
      panel(title + ' Discovery Tasks', div('', filters, table), back, render, true);
      const viewport = table.firstElementChild;
      viewport.scrollTop = scroll;
      viewport.onscroll = () => { scroll = viewport.scrollTop; };
    }
    function changePage(next) {
      page = next;
      scroll = 0;
      render();
    }
    render();
  }

  function resultFor(task) {
    if (task.status !== 'COMPLETE' || task.missing) return null;
    const artist = artists[task.artist];
    const album = albums[task.album];
    switch (task.type) {
      case 'SPOTIFY_ARTIST_DATA': return { id: artist.spotifyArtistId, name: artist.name,
        url: 'https://open.spotify.com/artist/' + artist.spotifyArtistId, genres: artist.genres };
      case 'SPOTIFY_TOP_TRACKS': return tracks.filter(song => song.artist === task.artist && song.topTrack).map(song => song.title);
      case 'MUSICBRAINZ_ALBUM_DATA': return { artist: artist.name, album: albumName(task.album), year: album.year, releaseType: album.releaseType };
      case 'MUSICBRAINZ_ARTIST_DATA': return { name: artist.name, country: artist.country };
      case 'ARTIST_AVATAR_IMAGE': return { image: artist.avatar };
      case 'ARTIST_BIO_IMAGE': return { image: artist.biographyArtwork };
      case 'ARTIST_BIO_IMAGE_FACES': return artist.biographyFaces || [];
    }
  }

  function jsonBlock(json, expanded = false) {
    const pre = el('pre', 'discovery-json');
    let offset = 0;
    for (const match of json.matchAll(/"(?:\\.|[^"\\])*"|true|false|null|-?\d+(?:\.\d+)?/g)) {
      const token = match[0];
      pre.append(json.slice(offset, match.index));
      offset = match.index + token.length;
      const kind = token[0] === '"' ? (json[offset] === ':' ? 'key' : 'string') : isNaN(Number(token)) ? 'literal' : 'number';
      if (expanded && token.startsWith('"https://')) {
        const link = el('a', 'discovery-string', token.slice(1, -1));
        link.href = link.textContent;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        pre.append('"', link, '"');
      } else pre.append(el('span', 'discovery-' + kind, token));
    }
    pre.append(json.slice(offset));
    return pre;
  }

  function showDiscoveryTask(index = 0, field = null, back = () => showDiscoveryTasks()) {
    const task = typeof index === 'number' ? history().flatMap(job => job.tasks)[index] : index;
    const render = () => showDiscoveryTask(task, null, back);
    if (previewState !== 'ready') return panel('Discovery Task', requestState(), back, render);
    const result = resultFor(task);
    const data = {
      result: ['Result', result],
      'raw-requests': ['Raw Requests', [{ type: task.type, artist: artists[task.artist].name,
        album: albums[task.album]?.name, cacheEnabled: task.cache }]],
      'raw-responses': ['Raw Responses', task.status === 'STARTED' ? null :
        [task.status === 'FAILED' ? { error: 'Request timed out' } : { data: result }]],
    };
    function more(key) {
      const [name, value] = data[key];
      panel(name, jsonBlock(JSON.stringify(value, null, 2), true), render, () => more(key), true);
    }
    if (data[field]?.[1]) return more(field);
    const sections = Object.entries(data).map(([key, [title, value]]) => {
      if (value == null) return [title, '—'];
      const json = JSON.stringify(value);
      const size = new Blob([json]).size;
      const preview = json.length > 1000 ? json.slice(0, 1000) + '…' : json;
      return [title, div('admin-row discovery-preview', jsonBlock(preview),
        el('small', '', size > 1024 ? (size / 1024).toFixed(1) + ' KB' : size + ' B'),
        button('action', 'More', () => more(key), 'More'))];
    });
    const updated = task.status === 'STARTED' ? '—' : date(task.start + task.duration * 1000);
    panel('Discovery Task', fields(['Created', date(task.start)], ['Updated', updated], ['Status', status(task)],
      ['Type', state(task.type)], ['Target', target(task)], ...sections), back, render);
  }

  return { showDiscovery, showDiscoveryJob, showDiscoveryTasks, showDiscoveryTask };
})();
