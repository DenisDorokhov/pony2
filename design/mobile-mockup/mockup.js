'use strict';

const { artists, tracks } = catalog;
const previewParams = new URLSearchParams(location.search);
const androidPreview = previewParams.get('platform') === 'android';
document.body.dataset.platform = androidPreview ? 'android' : 'web';
const albums = catalog.albums.map(album => ({ ...album, name: album.name ?? 'Unknown Album' }));
const tracksByAlbum = albums.map(() => []);
const topTracksByArtist = artists.map(() => []);
for (const track of tracks) {
  tracksByAlbum[track.album].push(track.id);
  if (track.topTrack) topTracksByArtist[track.artist].push(track.id);
}
for (const ids of tracksByAlbum) ids.sort(compareAlbumTracks);
const artistIds = artists.map((_, index) => index);
const artistGenres = sortedLabels(artists.flatMap(artist => artist.genres));
const countries = sortedLabels(artists.map(artist => artist.country));
const countryFlagCodes = {
  Finland: 'fi', France: 'fr', Germany: 'de', Italy: 'it', Netherlands: 'nl', Norway: 'no',
  Russia: 'ru', Sweden: 'se', Ukraine: 'ua', 'United Kingdom': 'gb', 'United States': 'us',
};
const artistNameCollator = new Intl.Collator(undefined, { sensitivity: 'accent' });
const artistIdsByName = artistIds.slice().sort((left, right) => artistNameCollator.compare(
  (artists[left].name ?? '').replace(/^the\s+/i, ''), (artists[right].name ?? '').replace(/^the\s+/i, '')
));
const artistIdsByUpdate = artistIds.slice().sort((left, right) => (artists[right].modified ?? '').localeCompare(artists[left].modified ?? ''));
const seededTracks = artists.map(artist => artist.albums.flatMap(albumTracks)[0]).filter(id => id !== undefined);
const firstArtistWithAlbums = artists.findIndex(artist => artist.albums.length > 0);
const previewAlbum = artists[firstArtistWithAlbums].albums[0];
const newArtists = new Set([...artistIdsByUpdate.slice(0, 2), ...shuffleSongs(artistIdsByUpdate.slice(2)).slice(0, 6)]);
const newAlbums = new Set([previewAlbum, ...shuffleSongs(albums.map((_, index) => index)).slice(0, Math.floor(albums.length / 8))]);
const releaseLabels = { LP: 'LP', EP: 'EP', Single: 'SINGLE', Live: 'LIVE', Compilation: 'COMP' };
const biographyLinkSources = {
  INSTAGRAM: ['Instagram', 'instagram'], FACEBOOK: ['Facebook', 'facebook'], X: ['X', 'twitter-x'],
  TIKTOK: ['TikTok', 'tiktok'], WIKIPEDIA: ['Wikipedia', 'wikipedia'], WHATSAPP: ['WhatsApp', 'whatsapp'],
  WEBSITE: ['Website', 'globe'],
};
const radioBatchSize = 20;
const modes = {
  NORMAL: ['vinyl-fill', 'Normal'],
  SHUFFLE: ['shuffle', 'Shuffle'],
  RADIO: ['broadcast-pin', 'Radio'],
  REPEAT_ONE: ['repeat-1', 'Repeat one'],
  REPEAT_ALL: ['repeat', 'Repeat all'],
};

const mainTabs = [
  ['library', 'list', 'Library'],
  ['search', 'search', 'Search'],
  ['queue', 'list-ol', 'Queue'],
  ['profile', 'gear-fill', 'Settings'],
];

const demoScreens = [
  ...(androidPreview ? [['server', 'Server Connection']] : []),
  ['library', 'Library'], ['search', 'Search'], [`artist:${firstArtistWithAlbums}`, 'Artist'], [`album:${previewAlbum}`, 'Album'],
  ['now', 'Player'], ['queue', 'Queue'], ['playlist:liked', 'Playlist'], ['profile', 'Profile'],
  ...(androidPreview ? [['media', 'System media controls']] : []),
];

const moreScreens = [
  ...(androidPreview ? [['login', 'Sign In']] : []),
  ['library:playlists', 'Library · Playlists'], ['library:history', 'Library · History'],
  ['playlist:mix', 'Custom Playlist'], ['playlist-edit:new', 'Create Playlist'], ['playlist-edit:mix', 'Edit Playlist'],
  [`bio:${artistIds.find(id => artists[id].biographyParagraphs?.length) ?? firstArtistWithAlbums}`, 'About Artist'],
  [`artist-likes:${firstArtistWithAlbums}`, 'Top Tracks'], [`artwork:${previewAlbum}`, 'Album Artwork'],
  [`artwork:${firstArtistWithAlbums}:artist`, 'Artist Artwork'],
  [`artist-edit:${firstArtistWithAlbums}`, 'Edit Artist'], [`album-edit:${previewAlbum}`, 'Edit Album'],
  ['profile-edit', 'Edit Profile'], ...(androidPreview ? [] : [['login', 'Sign In'], ['install', 'Installation']]),
  ['scanning', 'Scanning'], ['admin-details:scanning:0', 'Scan Job'],
  ['discovery', 'Discovery'], ['admin-details:discovery:0', 'Discovery Job'],
  ['admin-tasks', 'All Discovery Tasks'], ['admin-tasks:0', 'Job Discovery Tasks'],
  [`admin-tasks:artist:${firstArtistWithAlbums}`, 'Artist Discovery Tasks'],
  [`admin-tasks:album:${previewAlbum}`, 'Album Discovery Tasks'], ['admin-task:0', 'Discovery Task'],
  ['log', 'Log'], ['users', 'Users'], ['user-edit:new', 'Create User'], ['user-edit:anna', 'Edit User'],
  ['settings', 'System Settings'],
];

const truncationExamples = [
  ['example:artist-filter', 'Artists · Long active filter', 'library'],
  ['example:artist-genres', 'Artist · Wrapping genres', `artist:${firstArtistWithAlbums}`],
  ['example:queue-summary', 'Queue · Compact duration', 'queue'],
  ['example:similar-artists', 'About · Two-line artist names', `bio:${firstArtistWithAlbums}`],
];
const exampleGenre = artists[firstArtistWithAlbums].genres[0];
const longFilterLabel = 'Progressive atmospheric experimental psychedelic electronic instrumental art rock';

const dashboardScreens = {
  scanning: ['binoculars-fill', 'Scanning'], discovery: ['stars', 'Discovery'],
  log: ['receipt-cutoff', 'Log'], users: ['people-fill', 'Users'], settings: ['sliders', 'Settings'],
};

const systemJobs = {
  scanning: [
    { start: '2026-05-14 18:40:00', end: '2026-05-14 18:40:17', status: 'COMPLETE', message: 'Scan job completed.' },
    { start: '2026-05-13 18:40:00', end: '2026-05-13 18:40:06', status: 'FAILED', message: 'Unexpected error occurred when performing scan job.' },
  ],
  discovery: [
    { start: '2026-05-14 18:41:00', end: '2026-05-14 18:41:25', type: 'FULL', status: 'COMPLETE', message: 'Full discovery job completed, completed tasks: 2, failed tasks: 0.' },
    { start: '2026-05-13 18:42:00', end: '2026-05-13 18:42:04', type: 'ARTIST', status: 'MODERATE', message: 'Artist discovery completed with errors, completed tasks: 1, failed tasks: 1.' },
    { start: '2026-05-13 18:41:00', end: '2026-05-13 18:41:09', type: 'ALBUM', status: 'FAILED', message: 'Album discovery failed, completed tasks: 0, failed tasks: 1.' },
  ],
};
const logLevels = ['INFO', 'WARN', 'ERROR'];
const logRecords = [
  ['2026-05-14 18:41:25', 'INFO', systemJobs.discovery[0].message],
  ['2026-05-14 18:40:17', 'INFO', systemJobs.scanning[0].message],
  ['2026-05-13 18:42:04', 'WARN', systemJobs.discovery[1].message],
  ['2026-05-13 18:40:06', 'ERROR', systemJobs.scanning[1].message],
];
const discoveryTasks = [
  { job: 0, artistId: firstArtistWithAlbums, target: artists[firstArtistWithAlbums].name, type: 'MUSICBRAINZ_ARTIST_DATA', status: 'COMPLETE', date: '2026-05-14 18:41:01', result: { name: artists[firstArtistWithAlbums].name, country: artists[firstArtistWithAlbums].country } },
  { job: 0, artistId: firstArtistWithAlbums, albumId: previewAlbum, target: `${artists[firstArtistWithAlbums].name} - ${albums[previewAlbum].name}`, type: 'MUSICBRAINZ_ALBUM_DATA', status: 'COMPLETE', date: '2026-05-14 18:41:10', result: null },
  { job: 1, target: 'Another sample artist', type: 'MUSICBRAINZ_ARTIST_DATA', status: 'COMPLETE', date: '2026-05-13 18:42:00', result: { name: 'Another sample artist', country: 'Germany' } },
  { job: 1, target: 'Another sample artist', type: 'MUSICBRAINZ_ARTIST_DATA', status: 'FAILED', date: '2026-05-13 18:42:02', result: null },
  { job: 2, target: 'Another sample album', type: 'MUSICBRAINZ_ALBUM_DATA', status: 'FAILED', date: '2026-05-13 18:41:02', result: null },
];

const icon = name => `<i class="icon bi-${name}" aria-hidden="true"></i>`;
const art = (path, round = false) => `<span class="art${round ? ' art-round' : ''}${path ? '' : ' art-placeholder'}" aria-hidden="true"><img src="${escapeText(path ?? 'artwork-placeholder.png')}" alt="" loading="lazy" decoding="async"></span>`;
const appTitle = 'Pony · Music Streamer';
const brand = `<img src="logo-light.svg" data-logo-theme="light" alt="${appTitle}"><img src="logo-dark.svg" data-logo-theme="dark" alt="${appTitle}">`;
const time = seconds => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const countOf = (count, noun) => `${count.toLocaleString('en')} ${noun}${count === 1 ? '' : 's'}`;
const escapeText = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const labelList = values => values.filter(Boolean).join(' · ');
const progressPercent = (elapsed, duration) => duration > 0 ? 100 * elapsed / duration : 0;

function sortedLabels(values) {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function trackGenre(id) {
  return tracks[id].genre ?? 'Unknown Genre';
}

function songCountWithDuration(ids, compact = false) {
  let remainingSeconds = ids.reduce((total, id) => total + tracks[id].duration, 0);
  const parts = [];
  for (const [unit, seconds] of [['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1]]) {
    const amount = Math.floor(remainingSeconds / seconds);
    if (amount) parts.push(compact ? `${amount}${unit[0]}` : countOf(amount, unit));
    remainingSeconds %= seconds;
  }
  const duration = parts.join(' ') || (compact ? '0s' : '0 seconds');
  return labelList([countOf(ids.length, 'song'), duration]);
}

function albumArt(id) {
  return art(albums[id].artwork);
}

function compareAlbumTracks(left, right) {
  const a = tracks[left];
  const b = tracks[right];
  return (a.disc ?? 1) - (b.disc ?? 1) || (a.track ?? Infinity) - (b.track ?? Infinity) || left - right;
}

function iconButton(name, label, action, options = {}) {
  const pressed = options.pressed === undefined ? '' : ` aria-pressed="${options.pressed}"`;
  const classes = options.className ?? 'btn btn-sm btn-light';
  return `<button type="button" class="${classes} icon-button" data-action="${action}" aria-label="${escapeText(label)}" title="${escapeText(label)}"${pressed}${options.disabled ? ' disabled' : ''}>${icon(name)}</button>`;
}

function chip(label, action, pressed, className = 'btn-sm btn-light chip') {
  return `<button type="button" class="btn ${className}${pressed ? ' active' : ''}" data-action="${action}"${pressed === undefined ? '' : ` aria-pressed="${pressed}"`}>${escapeText(label)}</button>`;
}

function textButton(label, action, className = 'text-button', glyph = '') {
  const variant = className === 'primary' ? 'btn-primary' : className === 'minor' ? 'btn-link' : 'btn-light';
  return `<button type="button" class="btn ${variant} ${className}" data-action="${action}">${glyph ? icon(glyph) : ''}${label}</button>`;
}

function menuRow(glyph, title, action, tail = '', className = '') {
  const actionAttribute = action ? `data-action="${action}"` : 'disabled';
  return `<button type="button" class="list-group-item list-group-item-action menu-row ${className}" ${actionAttribute}>${icon(glyph)}<span>${escapeText(title)}</span>${tail ? `<span class="row-tail">${escapeText(tail)}</span>` : ''}</button>`;
}

function topbar(title, trailing = '', back = 'back', year) {
  const arrow = back === 'back' ? 'chevron-left' : 'chevron-down';
  const releaseYear = year ? ` (${year})` : '';
  const label = `${back === 'back' ? 'Back from' : 'Close'} ${title}${releaseYear}`;
  return `<div class="topbar"><button class="btn border-0 bg-transparent topbar-back" type="button" data-action="${back}" aria-label="${escapeText(label)}">${icon(arrow)}<span class="text-truncate">${escapeText(title)}</span>${releaseYear ? `<span class="flex-shrink-0 text-nowrap">${escapeText(releaseYear)}</span>` : ''}</button>${trailing}</div>`;
}

function requestState(state) {
  if (state.previewState === 'loading') {
    return '<div class="request-state" role="status"><span class="spinner-border text-body-secondary" aria-hidden="true"></span><span>Loading...</span></div>';
  }
  if (state.previewState === 'error') {
    return '<div class="request-state request-state-error" role="alert"><img src="error-indicator.png" width="20" height="20" alt=""><span>Operation failed!</span></div>';
  }
  return '';
}

function section(title, content, action = '') {
  return `<section class="section"><div class="section-head"><h3 class="h5">${escapeText(title)}</h3>${action}</div>${content}</section>`;
}

function field(label, type = 'text', name = '', value = '', { required = false, placeholder = '' } = {}) {
  const hint = placeholder ? ` placeholder="${escapeText(placeholder)}"` : '';
  return `<label class="field"><span class="form-label small text-body-secondary">${label}</span><input class="form-control control" type="${type}" name="${name}" value="${escapeText(value)}"${hint}${required ? ' required' : ''}></label>`;
}

function selectField(label, name, entries, selected = '') {
  return `<label class="field"><span class="form-label small text-body-secondary">${label}</span><select class="form-select control" name="${name}">${entries.map(entry => `<option value="${escapeText(entry)}"${entry === selected ? ' selected' : ''}>${escapeText(entry)}</option>`).join('')}</select></label>`;
}

function submit(label) {
  return `<button type="submit" class="btn btn-primary primary mt-1">${label}</button>`;
}

function shellHeader() {
  return `<header class="topbar"><h1 class="app-brand h6 mb-0">${brand}</h1></header>`;
}

function objectRow(image, title, subtitle, action, { trail = '', badges = '', current = false } = {}) {
  const label = `<strong>${escapeText(title)}</strong>`;
  return `<button type="button" class="list-group-item list-group-item-action object-row row-main${current ? ' current' : ''}" data-action="${action}">${image}<span class="row-body">${badges ? `<span class="catalog-title">${label}${badges}</span>` : label}${subtitle ? `<small>${escapeText(subtitle)}</small>` : ''}</span>${trail}</button>`;
}

function newBadge(show) {
  return show ? '<span class="catalog-badge new-badge">NEW</span>' : '';
}

function albumBadges(state, index) {
  const type = state.albumTypes.get(index) ?? albums[index].releaseType;
  const releaseBadge = Object.hasOwn(releaseLabels, type)
    ? `<span class="catalog-badge release-type-badge" data-release-type="${type}">${releaseLabels[type]}</span>`
    : '';
  return newBadge(newAlbums.has(index)) + releaseBadge;
}

function playlistIcon(id) {
  return `<span class="playlist-icon${id === 'liked' ? ' gold' : ''}">${icon(id === 'liked' ? 'star-fill' : 'music-note-list')}</span>`;
}

function inlinePlay(state, trackId, action) {
  const className = 'btn btn-light btn-lg play-button';
  if (action === 'transport' && state.route === 'now') {
    if (state.previewState === 'loading') {
      return `<button type="button" class="${className}" disabled><span class="spinner-border spinner-border-sm" role="status"><span class="visually-hidden">Loading...</span></span></button>`;
    }
    if (state.previewState === 'error') return iconButton('arrow-clockwise', 'Retry playback', action, { className });
  }
  const active = state.playing && state.current === trackId;
  return iconButton(active ? 'pause-fill' : 'play-fill', active ? 'Pause' : 'Play', action, { className, disabled: trackId === undefined });
}

function favoriteButton(state, id) {
  const liked = state.liked.has(id);
  return iconButton(liked ? 'star-fill' : 'star', liked ? 'Delete song from favorites' : 'Add song to favorites', `like:${id}`, { pressed: liked, className: `btn border-0 bg-transparent${liked ? ' liked' : ''}` });
}

function topTrackBadge(song) {
  return song.topTrack ? `<span class="top-track" title="Top track" aria-label="Top track">${icon('fire')}</span>` : '';
}

function trackRow(state, id, index, source = '') {
  const song = tracks[id];
  if (!song) return '';
  const inQueue = source === 'queue';
  const inHistory = source === 'history';
  const isCurrent = inQueue ? state.queueIndex === index : state.current === id;
  const isSelected = source === 'album' && state.selectedSong === id;
  const numbered = inQueue || source === 'album';
  const artist = artists[song.artist].name;
  const album = albums[song.album];
  const subtitle = inHistory ? `${artist} ${album.name}${album.year ? ` (${album.year})` : ''}` : artist;
  const badge = topTrackBadge(song);
  const playback = inQueue ? `queue-play:${index}` : `play:${id}:${source}:${index}`;
  let position = index + 1;
  if (source === 'album') position = song.track ?? position;
  if (inHistory) position = state.history.songs[index].age;
  const playbackIndicator = isCurrent ? icon(state.playing ? 'volume-up-fill' : 'volume-off-fill') : position;
  const ordinal = numbered || inHistory ? `<span class="ordinal${inHistory ? ' history-age' : ''}">${playbackIndicator}</span>` : '';
  const image = numbered ? '' : albumArt(song.album);
  return `<div class="track-row${isCurrent ? ' current' : ''}${isSelected ? ' selected' : ''}"><button class="btn row-main" type="button" data-action="${playback}"${inQueue && isCurrent ? ' aria-current="true"' : ''}>${ordinal}${image}<span class="row-body"><strong>${escapeText(song.title)}</strong><small>${escapeText(subtitle)}${badge}</small></span></button>${favoriteButton(state, id)}<span class="row-tail">${time(song.duration)}</span>${iconButton('three-dots-vertical', `Actions for ${song.title}`, `sheet:track:${id}:${source}:${index}`, { className: 'btn border-0 bg-transparent' })}</div>`;
}

function artistCountry(state, index) {
  return state.artistCountries.get(index) ?? artists[index].country;
}

function countryFlag(country) {
  const code = countryFlagCodes[country];
  return code ? `<img class="country-flag" src="flags/${code}.svg" alt="" width="20" height="15">` : '';
}

function artistArt(index) {
  const artist = artists[index];
  return art(artist.avatar ?? artist.artwork, Boolean(artist.avatar));
}

function catalogPlaybackIndicator(state) {
  return `<span class="playback-indicator">${icon(state.playing ? 'volume-up-fill' : 'volume-off-fill')}</span>`;
}

function artistRow(state, index) {
  const artist = artists[index];
  const current = tracks[state.current]?.artist === index;
  return objectRow(artistArt(index), artist.name, labelList([artist.genres[0], artistCountry(state, index)]), `go:artist:${index}`, {
    badges: newBadge(newArtists.has(index)), current, trail: current ? catalogPlaybackIndicator(state) : '',
  });
}

function playlistSongs(state, id) {
  return id === 'liked' ? state.favoriteOrder ?? [...state.liked] : state.playlists[id]?.songs ?? [];
}

function playlistRow(state, id) {
  const name = id === 'liked' ? 'Favorites' : state.playlists[id].name;
  return objectRow(playlistIcon(id), name, '', `go:playlist:${id}`);
}

function libraryArtistIds(state) {
  const filter = state.artistFilter;
  const ids = state.artistSort === 'name' ? artistIdsByName : artistIdsByUpdate;
  if (filter === 'all') return ids;
  if (filter === 'updated') return ids.filter(index => newArtists.has(index));
  if (filter.startsWith('country:')) {
    const country = filter.slice(8);
    return ids.filter(index => (artistCountry(state, index) ?? '') === country);
  }
  const genre = filter.slice(6);
  return ids.filter(index => genre ? artists[index].genres.includes(genre) : artists[index].genres.length === 0);
}

function artistFilterLabel(state, filter = state.artistFilter) {
  if (filter === 'all') return 'All Artists';
  if (filter === 'updated') return 'Recently Updated';
  if (state.truncationExample === 'example:artist-filter' && filter === `genre:${exampleGenre}`) return longFilterLabel;
  return filter.slice(filter.indexOf(':') + 1) || (filter === 'genre:' ? 'Unknown Genre' : 'Unknown Country');
}

function artistFilterSheet(state, panelId) {
  const fieldId = `${panelId}-artist-filter`;
  return `<form data-form="filters">
    <div class="field">
      <label class="form-label small text-body-secondary" for="${fieldId}">Filter</label>
      <div class="artist-filter-controls">
        <button id="${fieldId}" type="button" class="btn btn-sm btn-light artist-filter-trigger" data-action="sheet:artist-filter-picker">
          ${icon('search')}<span class="text-truncate">${escapeText(artistFilterLabel(state, state.artistFilterDraft))}</span>
        </button>
        <button type="button" class="btn btn-sm btn-light" data-action="reset-artist-filter">Reset</button>
      </div>
    </div>
    ${selectField('Sort by', 'order', Object.values(sortTitles), state.artistSortDraft)}
    <div class="form-actions"><button type="submit" class="btn btn-primary primary">Apply</button></div>
  </form>`;
}

function artistFilterPicker(state, panelId) {
  const searchId = `${panelId}-filter-search`;
  const option = (value, count) => {
    const label = escapeText(artistFilterLabel(state, value));
    return `<button type="button" class="artist-filter-option${value === state.artistFilterDraft ? ' selected' : ''}"
                    data-action="artist-filter:${escapeText(encodeURIComponent(value))}" data-filter-label="${label}">
      <span class="artist-filter-name">${label}</span><span class="row-tail">${count}</span>
    </button>`;
  };
  const group = (title, items) => `<div data-filter-group>${title ? `<h4>${title}</h4>` : ''}${items.join('')}</div>`;
  const genres = artistGenres.map(genre =>
    option(`genre:${genre}`, artists.filter(artist => artist.genres.includes(genre)).length));
  const unknownGenreCount = artists.filter(artist => !artist.genres.length).length;
  if (unknownGenreCount) genres.push(option('genre:', unknownGenreCount));
  const artistCountries = artistIds.map(index => artistCountry(state, index));
  const countryOptions = sortedLabels(artistCountries).map(country =>
    option(`country:${country}`, artistCountries.filter(value => value === country).length));
  const unknownCountryCount = artistCountries.filter(country => !country).length;
  if (countryOptions.length && unknownCountryCount) countryOptions.push(option('country:', unknownCountryCount));
  return `<div class="artist-filter-picker">
    <div class="artist-filter-controls">
      <div class="artist-filter-search position-relative">
        <label class="visually-hidden" for="${searchId}">Search filters</label>
        <input id="${searchId}" class="form-control control" type="text" inputmode="search" autocomplete="off" autocapitalize="off"
               placeholder="Search filters" data-field="filter-search">
        <span class="artist-filter-search-icon pe-none">${icon('search')}</span>
        <button type="button" class="btn artist-filter-clear" title="Clear filter search" hidden>${icon('x-lg')}</button>
      </div>
      <button type="button" class="btn btn-sm btn-light" data-action="reset-artist-filter">Reset</button>
    </div>
    <div class="artist-filter-results">
      ${group('', [option('all', artists.length), option('updated', newArtists.size)])}
      ${genres.length ? group('Genres', genres) : ''}${countryOptions.length ? group('Countries', countryOptions) : ''}
      <p class="quiet text-center small mb-0" data-filter-empty hidden>No matching filters.</p>
    </div>
  </div>`;
}

function updateArtistFilterResults(input) {
  const picker = input.closest('.artist-filter-picker');
  const query = input.value.trim().toLocaleLowerCase();
  const results = picker.querySelector('.artist-filter-results');
  for (const group of results.querySelectorAll('[data-filter-group]')) {
    for (const option of group.querySelectorAll('[data-filter-label]')) {
      const label = option.dataset.filterLabel.toLocaleLowerCase();
      option.hidden = !label.includes(query);
    }
    group.hidden = !group.querySelector('[data-filter-label]:not([hidden])');
  }
  results.querySelector('[data-filter-empty]').hidden = Boolean(results.querySelector('[data-filter-group]:not([hidden])'));
  picker.querySelector('.artist-filter-clear').hidden = !input.value;
  results.scrollTop = 0;
}

function removableArtistChip(label, action, title) {
  return `<button type="button" class="btn btn-light active active-filter d-inline-flex align-items-center gap-1 mw-100"
                  title="${title}" data-action="${action}"><span class="text-truncate">${escapeText(label)}</span>${icon('x-lg')}</button>`;
}

function libraryScreen(state) {
  const artistsTab = state.libraryTab === 'artists';
  const playlistTab = state.libraryTab === 'playlists';
  const historyTab = state.libraryTab === 'history';
  const status = requestState(state);
  let counter;
  let action = '';
  let filters = '';
  let content;
  if (artistsTab) {
    const filterChip = state.artistFilter !== 'all' ? removableArtistChip(artistFilterLabel(state), 'clear-filter', 'Clear filter') : '';
    const sortChip = state.artistSort === 'recent' ? removableArtistChip('By update', 'clear-artist-sort', 'Reset sorting') : '';
    if (filterChip || sortChip) filters = `<div class="library-filter d-flex flex-wrap gap-2 mt-3">${filterChip}${sortChip}</div>`;
    counter = labelList([countOf(artists.length, 'artist'), countOf(albums.length, 'album'), countOf(tracks.length, 'song')]);
    action = iconButton('sliders', 'Filters and sorting', 'sheet:filters');
    content = '<div class="artist-list"><div class="list-group artist-window"></div></div>';
  } else if (playlistTab) {
    const playlists = ['liked', ...Object.keys(state.playlists)];
    counter = countOf(playlists.length, 'playlist');
    action = iconButton('plus', 'Create Playlist', 'go:playlist-edit:new');
    content = `<div class="list-group">${playlists.map(id => playlistRow(state, id)).join('')}</div>`;
  } else {
    const { songs, totalCount } = state.history;
    const total = `${countOf(totalCount, 'song')} in history`;
    counter = songs.length === totalCount ? total : `${songs.length} of ${total}`;
    content = historyList(state);
  }
  return `<div class="main-screen-header">
    ${shellHeader()}
    <div class="intro">
      <div class="library-tabs" role="group" aria-label="Library sections">
        ${chip('Artists', 'lib:artists', artistsTab, 'library-tab')}
        ${chip('Playlist', 'lib:playlists', playlistTab, 'library-tab')}
        ${chip('History', 'lib:history', historyTab, 'library-tab')}
      </div>
      ${action}
    </div>
    <p class="library-count small text-body-secondary text-truncate mt-2 mb-0">${status && !playlistTab ? '&nbsp;' : counter}</p>
    ${filters}
  </div>
  <div class="library-content${status ? ' request-pending' : ''}"><div class="library-scroll">${status || content}</div></div>`;
}

function historyList(state) {
  const rows = state.history.songs.map(({ id }, index) => trackRow(state, id, index, 'history')).join('');
  return rows ? `<div class="list-group">${rows}</div>` : '<p class="quiet text-center">No songs played yet :-(</p>';
}

function mountArtistList(state, view) {
  const list = view.querySelector('.artist-list');
  if (!list) return;

  const ids = libraryArtistIds(state);
  if (!ids.length) {
    list.outerHTML = '<p class="quiet">No matching artists found :-(</p>';
    return;
  }

  const rows = list.firstElementChild;
  const rowHeight = parseFloat(getComputedStyle(list).getPropertyValue('--artist-row-height'));
  const buffer = 4;
  let start = 0;
  let end = 0;
  let frame = 0;
  list.style.height = `${ids.length * rowHeight}px`;

  function listOffset() {
    return list.getBoundingClientRect().top - view.getBoundingClientRect().top - view.clientTop;
  }

  function renderRows(from, to) {
    return ids.slice(from, to).map(index => artistRow(state, index)).join('');
  }

  function renderRange() {
    if (!view.clientHeight) return;
    const offset = listOffset();
    const nextStart = Math.max(0, Math.floor(-offset / rowHeight) - buffer);
    const nextEnd = Math.min(ids.length, Math.max(0, Math.ceil((view.clientHeight - offset) / rowHeight)) + buffer);
    if (start === nextStart && end === nextEnd) return;

    const keepStart = Math.max(start, nextStart);
    const keepEnd = Math.min(end, nextEnd);
    if (keepStart < keepEnd) {
      for (let index = start; index < keepStart; index++) rows.firstElementChild.remove();
      for (let index = end; index > keepEnd; index--) rows.lastElementChild.remove();
      rows.insertAdjacentHTML('afterbegin', renderRows(nextStart, keepStart));
      rows.insertAdjacentHTML('beforeend', renderRows(keepEnd, nextEnd));
    } else {
      rows.innerHTML = renderRows(nextStart, nextEnd);
    }
    rows.style.transform = `translateY(${nextStart * rowHeight}px)`;
    start = nextStart;
    end = nextEnd;
  }

  function scheduleRender() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      renderRange();
    });
  }

  rows.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const edge = event.shiftKey ? rows.firstElementChild : rows.lastElementChild;
    const next = event.shiftKey ? start - 1 : end;
    if (event.target !== edge || next < 0 || next >= ids.length) return;

    event.preventDefault();
    const offset = listOffset() + next * rowHeight;
    view.scrollTop += offset < 0 ? offset : Math.max(0, offset + rowHeight - view.clientHeight);
    renderRange();
    rows.children[next - start]?.focus({ preventScroll: true });
  });

  const observer = new ResizeObserver(scheduleRender);
  observer.observe(view);
  view.addEventListener('scroll', scheduleRender, { passive: true });
  return {
    renderRange,
    centerCurrent() {
      const index = ids.indexOf(tracks[state.current]?.artist);
      if (index >= 0) view.scrollTop += listOffset() + (index + .5) * rowHeight - view.clientHeight / 2;
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      view.removeEventListener('scroll', scheduleRender);
    },
  };
}

function searchResults(state) {
  const status = requestState(state);
  if (status) return status;
  const query = state.query.trim().toLocaleLowerCase();
  if (query.length < 2) return '';
  const limit = 20;
  const matches = text => text.toLocaleLowerCase().includes(query);
  const foundArtists = artistIds.filter(i => matches(artists[i].name)).slice(0, limit)
    .map(i => objectRow(artistArt(i), artists[i].name, '', `go:artist:${i}`)).join('');
  const foundAlbums = albums.map((_, index) => index).filter(index => {
    const album = albums[index];
    return matches(`${album.name} ${artists[album.artist].name}`);
  }).slice(0, limit).map(index => {
    const album = albums[index];
    return objectRow(albumArt(index), album.name, labelList([artists[album.artist].name, album.year]), `go:album:${index}`);
  }).join('');
  const foundTracks = tracks.filter(track => matches(`${track.title} ${artists[track.artist].name} ${albums[track.album].name}`)).slice(0, limit);
  if (!foundArtists && !foundAlbums && !foundTracks.length) return '<p class="quiet" role="status">No results found.</p>';
  const songResults = foundTracks.map(track => {
    const artist = artists[track.artist];
    const favorite = state.liked.has(track.id) ? `<span class="search-favorite" title="Favorite" aria-label="Favorite">${icon('star-fill')}</span>` : '';
    const badges = favorite + topTrackBadge(track);
    return objectRow(albumArt(track.album), track.title, labelList([artist.name, albums[track.album].name]), `go-song:${track.id}`, {
      trail: badges ? `<span class="d-inline-flex align-items-center flex-shrink-0">${badges}</span>` : '',
    });
  }).join('');
  return `${foundArtists ? section('Artists', `<div class="list-group">${foundArtists}</div>`) : ''}${songResults ? section('Songs', `<div class="list-group">${songResults}</div>`) : ''}${foundAlbums ? section('Albums', `<div class="list-group">${foundAlbums}</div>`) : ''}`;
}

function searchScreen(state) {
  return `<div class="main-screen-header">
    ${shellHeader()}
    <div class="search-box position-relative"><input class="form-control control pe-5" type="search" aria-label="Search" placeholder="Search" data-field="query" value="${escapeText(state.query)}"><span class="search-icon position-absolute top-50 end-0 translate-middle-y me-3 pe-none">${icon('search')}</span></div>
  </div>
  <div class="search-results">${searchResults(state)}</div>`;
}

function artistLikes(state, id) {
  const favorites = [...state.liked].filter(track => tracks[track].artist === id);
  const topTracks = topTracksByArtist[id].filter(track => !state.liked.has(track));
  return { songs: [...favorites, ...topTracks], favoriteCount: favorites.length, topTrackCount: topTracks.length };
}

function artistLikesStatistics({ favoriteCount, topTrackCount }, name) {
  if (!topTrackCount) return `${countOf(favoriteCount, 'favorite song')} of ${name}`;
  const topTracks = countOf(topTrackCount, 'top track');
  if (!favoriteCount) return `${topTracks} of ${name}`;
  return `${favoriteCount.toLocaleString('en')} favorite and ${topTracks} of ${name}`;
}

function artistScreen(state, id) {
  const status = requestState(state);
  if (status) return `${topbar('Artists')}${status}`;
  const artist = artists[id];
  const albumIds = sortedAlbums(artist, state.albumSort);
  const songs = albumIds.flatMap(albumTracks);
  const likes = artistLikes(state, id);
  const likesButton = likes.songs.length ? `<button class="btn btn-light text-button artist-likes-button" type="button" data-action="go:artist-likes:${id}" aria-label="${escapeText(artistLikesStatistics(likes, artist.name))}">${icon(likes.favoriteCount ? 'star-fill' : 'fire')}<span>${likes.songs.length}</span></button>` : '';
  const sortButton = iconButton('sort-alpha-down', 'Sort albums', 'sheet:album-sort');
  const country = artistCountry(state, id);
  const flag = countryFlag(country);
  const countryLabel = flag ? `<button class="btn btn-link p-0 border-0 artist-country" type="button" data-action="filter-artists:country:${encodeURIComponent(country)}">${flag}${escapeText(country)}</button>` : country ? `<span>${escapeText(country)}</span>` : '';
  const example = state.truncationExample === 'example:artist-genres' && id === firstArtistWithAlbums;
  const genres = example ? [
    [exampleGenre, exampleGenre],
    ['Progressive', 'Atmospheric Progressive Metal'],
    ['Folk Metal', 'Folk Metal'],
    ['Electronic', 'AtmosphericProgressiveInstrumentalExperimentalElectronicPsychedelicArtRock'],
  ] : artist.genres.map(genre => [genre, genre]);
  const genreLabels = genres.map(([genre, label], index) => `<span class="artist-origin-item d-flex align-items-center gap-1 mw-100">
    ${countryLabel || index ? '<span>·</span>' : ''}
    <button class="btn btn-link p-0 border-0 artist-genre text-truncate" type="button" data-action="filter-artists:genre:${encodeURIComponent(genre)}">${escapeText(label)}</button>
  </span>`).join('');
  const counts = labelList([countOf(artist.albums.length, 'album'), countOf(songs.length, 'song')]);
  const metadata = `<div class="sub artist-origin d-flex flex-wrap align-items-center column-gap-1">${countryLabel}${genreLabels}<div class="w-100">${escapeText(counts)}</div></div>`;
  const image = artistArt(id);
  const artwork = artist.avatar || artist.artwork ? `<button class="btn p-0 border-0 bg-transparent artist-art-link${artist.avatar ? ' rounded-circle' : ''}" type="button" aria-label="View artwork ${escapeText(artist.name)}" data-action="go:artwork:${id}:artist">${image}</button>` : image;
  const about = state.config.discovery && artist.spotifyArtistId ? iconButton('book', 'About', `go:bio:${id}`) : '';
  const currentAlbum = tracks[state.current]?.album;
  const albumTiles = albumIds.map(index => {
    const album = albums[index];
    const current = currentAlbum === index;
    const subtitle = labelList([album.year, countOf(albumTracks(index).length, 'song')]);
    const badges = albumBadges(state, index);
    return `<li class="album-tile"><button type="button" class="btn album-link${current ? ' current' : ''}" data-action="go:album:${index}">
      ${albumArt(index)}<span class="album-label"><span class="album-label-text">
        <strong class="album-title text-truncate">${escapeText(album.name)}</strong>
        <span class="album-details"><span class="album-count text-truncate">${escapeText(subtitle)}</span>${badges ? `<span class="album-badges">${badges}</span>` : ''}</span>
      </span>${current ? catalogPlaybackIndicator(state) : ''}</span>
    </button></li>`;
  }).join('');
  return `${topbar(artist.name)}<div class="detail-head artist-head d-flex align-items-center gap-3">${artwork}<div class="artist-info"><div class="catalog-heading"><h2>${escapeText(artist.name)}</h2>${newBadge(newArtists.has(id))}</div>${metadata}</div></div>
    <div class="detail-actions">${about}${likesButton}${sortButton}<span class="spacer"></span>${iconButton('three-dots-vertical', 'Artist actions', `sheet:artist:${id}`)}${inlinePlay(state, songs[0], `artist-play:${id}`)}</div>
    ${albumTiles ? `<ul class="album-grid mt-3">${albumTiles}</ul>` : '<p class="quiet">No albums yet.</p>'}`;
}

function sortedAlbums(artist, order) {
  return artist.albums.slice().sort((left, right) => {
    const a = albums[left];
    const b = albums[right];
    const byName = a.name.localeCompare(b.name);
    if (order === 3) return (b.modified ?? '').localeCompare(a.modified ?? '') || byName;
    if (order === 2) return byName;
    if (order === 1) return (a.year ?? Infinity) - (b.year ?? Infinity) || byName;
    return (b.year ?? -Infinity) - (a.year ?? -Infinity) || byName;
  });
}

function albumScreen(state, id) {
  const status = requestState(state);
  if (status) return `${topbar('Unknown Album')}${status}`;
  const album = albums[id];
  const artist = artists[album.artist];
  const ids = albumTracks(id);
  const songs = ids.map(index => tracks[index]);
  const badges = albumBadges(state, id);
  const year = album.year ? `<span>${escapeText(album.year)}</span>` : '';
  const release = badges || year ? `<span class="d-inline-flex align-items-baseline gap-1">${badges}${year}</span>${year ? ' · ' : ' '}` : '';
  const metadata = release + escapeText(songCountWithDuration(ids));
  const artwork = `<div class="album-artwork">
    <button type="button" class="album-art-link" aria-label="View artwork ${escapeText(album.name)}" data-action="go:artwork:${id}">${albumArt(id)}</button>
  </div>`;
  const discs = [...new Set(songs.map(song => song.disc ?? 1))];
  const songRows = discs.map(disc => {
    const heading = discs.length > 1 ? `<h4 class="h6 mt-3 mb-2">Disc ${disc}</h4>` : '';
    return heading + songs.filter(song => (song.disc ?? 1) === disc).map((track, index) => trackRow(state, track.id, index, 'album')).join('');
  }).join('');
  return `${topbar(album.name, '', 'back', album.year)}<div class="album-header">
    <div class="detail-head album-head">${artwork}<div class="album-info"><h2>${escapeText(album.name)}</h2><p class="sub">${metadata}</p></div></div>
    <div class="detail-actions"><button class="btn btn-link minor artist-link px-0" type="button" data-action="go:artist:${album.artist}">${artistArt(album.artist)}<span class="text-truncate">${escapeText(artist.name)}</span></button><span class="spacer"></span>${iconButton('three-dots-vertical', 'Album actions', `sheet:album:${id}`)}${inlinePlay(state, songs[0]?.id, `album-play:${id}`)}</div>
  </div>${section('Songs', songRows || '<p class="quiet">No songs yet.</p>')}`;
}

function nowScreen(state) {
  const song = tracks[state.current];
  if (!song) return `${topbar('Now Playing', '', 'close-now')}<h2>${appTitle}</h2>`;
  const artist = artists[song.artist];
  return `${topbar('Now Playing', iconButton('three-dots-vertical', 'Song actions', `sheet:track:${song.id}:now:0`), 'close-now')}
    <div class="now">
      <button class="now-art" type="button" aria-label="View artwork" data-action="go:artwork:${song.album}">${albumArt(song.album)}</button>
      <div class="now-controls">
        <div class="now-title"><div class="spacer"><h2><button class="btn btn-link border-0 p-0 text-start" type="button" data-action="go-song:${song.id}">${escapeText(song.title)}</button></h2><p class="sub">${escapeText(artist.name)} · ${escapeText(albums[song.album].name)}</p></div>${favoriteButton(state, song.id)}</div>
        ${state.previewState === 'error' ? requestState(state) : ''}
        <label class="seek"><input class="form-range"${state.previewState === 'ready' ? '' : ' disabled'} type="range" min="0" max="${song.duration}" value="${state.progress}" style="--seek-fill: ${progressPercent(state.progress, song.duration)}%" data-field="seek" aria-label="Playback position"><span class="time"><span class="elapsed">${time(state.progress)}</span><span>${time(song.duration)}</span></span></label>
        <div class="transport">${iconButton(modes[state.mode][0], `Mode: ${modes[state.mode][1]}`, 'sheet:modes')}${iconButton('skip-backward-fill', 'Previous song', 'previous', { className: 'btn btn-light' })}${inlinePlay(state, state.current, 'transport')}${iconButton('skip-forward-fill', 'Next song', 'next', { className: 'btn btn-light', disabled: !hasNextSong(state) })}${iconButton('list-ol', 'Queue', 'go:queue')}</div>
      </div>
    </div>`;
}

function queueScreen(state) {
  const status = requestState(state);
  const rows = state.queue.map((id, index) => `<li>${trackRow(state, id, index, 'queue')}</li>`).join('');
  const summary = status || !state.queue.length ? '' : songCountWithDuration(state.queue, true);
  const statistics = state.queue.length
    ? `<p class="small text-body-secondary text-truncate mb-0"${summary ? ` title="${escapeText(summary)}"` : ''}>${summary || '&nbsp;'}</p>`
    : '';
  return `<div class="main-screen-header">
    ${shellHeader()}
    <div class="intro queue-header"><div class="queue-heading"><h2 class="h5 mb-0">Playback Queue</h2>${statistics}</div>${iconButton(modes[state.mode][0], 'Playback mode', 'sheet:modes')}</div>
  </div>
  ${status || (rows ? `<ol class="queue-list reorderable-track-list" role="list" aria-label="Playback queue">${rows}</ol>` : '<p class="quiet">Your playback queue is currently empty.</p>')}`;
}

function mountTrackReorder(list, move) {
  let drag;
  let suppressClick = false;

  function start(target, y, delay) {
    finish(false);
    suppressClick = false;
    const button = target.closest('button');
    if (button && !button.classList.contains('row-main')) return;
    const row = target.closest('li');
    if (!row) return;
    const index = [...list.children].indexOf(row);
    drag = { row, index, target: index, start: y, readyAt: performance.now() + delay, active: false };
  }

  function update(event, y) {
    if (!drag) return;
    const distance = y - drag.start;
    if (!drag.active && Math.abs(distance) < 5) return;
    if (performance.now() < drag.readyAt || !event.cancelable) {
      finish(false);
      return;
    }
    event.preventDefault();
    drag.active = true;
    const rowHeight = drag.row.offsetHeight;
    const last = list.children.length - 1;
    const shift = Math.max(-drag.index * rowHeight, Math.min((last - drag.index) * rowHeight, distance));
    list.children[drag.target].classList.remove('track-drop-target');
    drag.target = drag.index + Math.round(shift / rowHeight);
    if (drag.target !== drag.index) list.children[drag.target].classList.add('track-drop-target');
    drag.row.classList.add('track-dragging');
    drag.row.style.transform = `translateY(${shift}px)`;
  }

  function finish(commit) {
    if (!drag) return;
    const { row, index, target, active } = drag;
    drag = undefined;
    if (!active) return;
    suppressClick = true;
    list.children[target].classList.remove('track-drop-target');
    row.classList.remove('track-dragging');
    row.style.removeProperty('transform');
    if (commit && index !== target) move(index, target);
  }

  list.addEventListener('touchstart', event => {
    if (event.touches.length === 1) start(event.target, event.touches[0].clientY, 250);
    else finish(false);
  }, { passive: true });
  list.addEventListener('touchmove', event => update(event, event.touches[0].clientY), { passive: false });
  list.addEventListener('touchend', () => finish(true));
  list.addEventListener('touchcancel', () => finish(false));
  list.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' || !event.isPrimary || event.button !== 0) return;
    start(event.target, event.clientY, 0);
    if (drag) event.target.setPointerCapture(event.pointerId);
  });
  list.addEventListener('pointermove', event => {
    if (event.pointerType !== 'touch') update(event, event.clientY);
  });
  list.addEventListener('pointerup', event => {
    if (event.pointerType !== 'touch') finish(true);
  });
  list.addEventListener('lostpointercapture', event => {
    if (event.pointerType !== 'touch') finish(false);
  });
  list.addEventListener('click', event => {
    if (!suppressClick) return;
    event.stopPropagation();
    suppressClick = false;
  }, { capture: true });
  list.addEventListener('contextmenu', event => {
    if (drag) event.preventDefault();
  });
}

function playlistScreen(state, id) {
  const status = requestState(state);
  if (status) return `${topbar('Playlist')}${status}`;
  const liked = id === 'liked';
  const name = liked ? 'Favorites' : escapeText(state.playlists[id]?.name ?? 'Playlist');
  const songs = playlistSongs(state, id);
  const shown = songs.map((trackId, index) => ({ trackId, index })).filter(({ trackId }) => !state.playlistGenre || trackGenre(trackId) === state.playlistGenre);
  const statistics = songs.length ? `<p class="sub">${songCountWithDuration(songs, true)}</p>` : '';
  const emptyLabel = songs.length ? 'No matching songs found.' : 'Playlist is empty.';
  const actions = liked ? '' : iconButton('three-dots-vertical', 'Playlist actions', `sheet:playlist:${id}`);
  const rows = shown.map(({ trackId, index }) => `<li>${trackRow(state, trackId, index, `playlist-${id}`)}</li>`).join('');
  return `${topbar('Playlist')}<div class="detail-head playlist-head d-flex align-items-center gap-3">${playlistIcon(id)}<div><h2>${name}</h2>${statistics}</div></div>
    <div class="detail-actions">${chip(state.playlistGenre || 'All Genres', `sheet:playlist-genres:${id}`, Boolean(state.playlistGenre))}<span class="spacer"></span>${actions}${iconButton('play-fill', 'Play playlist', `playlist-play:${id}`, { className: 'btn btn-light btn-lg play-button', disabled: !shown.length })}</div>
    ${section('Songs', rows ? `<ul class="list-unstyled mb-0${state.playlistGenre ? '' : ' reorderable-track-list'}" role="list">${rows}</ul>` : `<p class="quiet">${emptyLabel}</p>`)}`;
}

function profileScreen(state) {
  const status = requestState(state);
  const header = `<div class="main-screen-header">${shellHeader()}</div>`;
  if (status) return `${header}${status}`;
  const theme = state.theme === 'dark' ? menuRow('moon-stars-fill', 'Theme', 'theme', 'Dark') : menuRow('sun-fill', 'Theme', 'theme', 'Light');
  return `${header}<h2 class="h5">${escapeText(state.profileName)}</h2>
    <div class="row-group">${menuRow('person-lines-fill', 'Profile', 'go:profile-edit')}${theme}${menuRow('box-arrow-right', 'Logout', 'go:login')}</div>
    ${state.admin ? `<section class="section"><div class="section-head"><h3 class="h6">System</h3></div>
      <div class="list-group mt-3">${Object.entries(dashboardScreens).filter(([route]) => route !== 'discovery' || state.config.discovery).map(([route, [glyph, label]]) => menuRow(glyph, label, `go:${route}`)).join('')}</div>
    </section>` : ''}`;
}

function systemStatus(status) {
  return `<span data-status="${status}">${status}</span>`;
}

function systemJob(state, screen, index) {
  const job = systemJobs[screen][index];
  const status = index === 0 ? state.jobs.get(screen) ?? job.status : job.status;
  const label = screen === 'scanning' ? 'Scan job' : 'Full discovery job';
  const message = {
    STARTED: `${label} started.`, FAILED: `${label} failed.`, INTERRUPTED: `${label} has been interrupted.`,
  };
  return { ...job, status, message: status === job.status ? job.message : message[status] };
}

function systemJobList(state, screen) {
  const discovery = screen === 'discovery';
  const running = state.jobs.get(screen) === 'STARTED';
  const progress = running ? discovery ? 'planning...' : 'searching song files...' : 'inactive';
  const rows = systemJobs[screen].map((_, index) => {
    const job = systemJob(state, screen, index);
    const details = iconButton('file-text', 'Details', `go:admin-details:${screen}:${index}`, { className: 'btn btn-light d-inline-flex align-items-center justify-content-center border-0 p-0 job-details', disabled: !discovery && !['COMPLETE', 'FAILED'].includes(job.status) });
    return `<tr><td><div class="small text-body-secondary">${job.start}</div><div class="d-flex flex-wrap gap-2">${job.type ? `<span data-job-type="${job.type}">${job.type}</span>` : ''}${systemStatus(job.status)}</div><div>${job.message}</div></td><td class="details-cell">${details}</td></tr>`;
  }).join('');
  return `<dl class="job-progress">
      <dt>Status:</dt><dd>${progress}</dd>
      <dt>Progress:</dt><dd><div class="progress" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100"${running ? '' : ' aria-valuenow="0"'}><div class="progress-bar${running ? ' progress-bar-striped progress-bar-animated w-100' : ''}"></div></div></dd>
    </dl>
    <div class="d-flex justify-content-between flex-wrap gap-2 mb-3">
      <button class="btn btn-primary" type="button" data-action="job:${screen}"${running ? ' disabled' : ''}>${discovery ? 'Full Discovery' : 'Re-Scan'}</button>
      ${discovery ? '<button class="btn btn-outline-dark" type="button" data-action="go:admin-tasks">All Tasks</button>' : ''}
    </div>
    ${requestState(state) || `<table class="table table-striped align-middle border small system-records" aria-label="${discovery ? 'Discovery Jobs' : 'Scan Jobs'}"><tbody>${rows}</tbody></table>`}`;
}

function systemLogRows(level) {
  return logRecords.filter(([, entryLevel]) => logLevels.indexOf(entryLevel) >= logLevels.indexOf(level))
    .map(([date, entryLevel, message]) => `<tr><td><div class="d-flex flex-wrap align-items-baseline gap-2"><span class="small text-body-secondary">${date}</span>${systemStatus(entryLevel)}</div><div>${message}</div></td></tr>`).join('');
}

function adminScreen(state, screen) {
  const [glyph, title] = dashboardScreens[screen];
  let body = '';
  if (screen === 'scanning' || screen === 'discovery') body = systemJobList(state, screen);
  if (screen === 'log') {
    const options = logLevels.map(level => `<option${level === state.logLevel ? ' selected' : ''}>${level}</option>`).join('');
    body = `<select class="form-select control w-auto mb-3" aria-label="Minimum log level" data-field="log-level">${options}</select>
      ${requestState(state) || `<table class="table table-striped border small system-records system-log" aria-label="Log"><tbody>${systemLogRows(state.logLevel)}</tbody></table>`}`;
  }
  if (screen === 'users') {
    const users = Object.entries(state.users).map(([id, user]) => menuRow('person', user.name, `go:user-edit:${id}`, user.role)).join('');
    const status = requestState(state);
    body = `<div class="row-group">${menuRow('plus', 'Create User', 'go:user-edit:new')}${status || menuRow('person', state.profileName, 'go:user-edit:admin', 'Admin') + users}</div>`;
  }
  if (screen === 'settings') {
    const config = state.config;
    body = `<form data-form="settings">${field('Library Folders', 'text', 'folder', config.folder)}<label class="form-check"><input class="form-check-input" type="checkbox" name="discovery"${config.discovery ? ' checked' : ''}> <span class="form-check-label">Discovery Enabled</span></label>${field('LLM URL', 'url', 'url', config.url)}${field('LLM Model', 'text', 'model', config.model)}${field('LLM API Key', 'password', 'key', config.key)}${submit('Save')}</form>`;
  }
  return `${topbar('System')}<div class="system-content"><h2 class="h5 d-flex align-items-center gap-2 mb-3">${icon(glyph)}${title}</h2>${body}</div>`;
}

function adminJobDetails(state, screen, index) {
  const job = systemJob(state, screen, index);
  const discovery = screen === 'discovery';
  return `${topbar(dashboardScreens[screen][1])}<div class="system-content"><h2 class="h5 mb-3">${discovery ? 'Discovery Job' : 'Scan Job'}</h2>
    ${requestState(state) || `<dl class="job-progress">
      <dt>Created:</dt><dd>${job.start}</dd>
      ${job.status === 'STARTED' ? '' : `<dt>Updated:</dt><dd>${job.end}</dd>`}
      ${job.type ? `<dt>Type:</dt><dd data-job-type="${job.type}">${job.type}</dd>` : ''}
      <dt>Status:</dt><dd>${systemStatus(job.status)}</dd>
      <dt>Log message:</dt><dd>${job.message}</dd>
    </dl>
    ${discovery ? `<div class="d-flex align-items-center gap-2"><strong>Tasks:</strong><span>${discoveryTasks.filter(task => task.job === index).length}</span><button type="button" class="btn btn-outline-dark" data-action="go:admin-tasks:${index}">Details</button></div>` : ''}`}
    </div>`;
}

function discoveryTaskRows(state) {
  const [, scope, entityId] = state.route.split(':');
  const detailScope = state.route.slice('admin-tasks'.length);
  return discoveryTasks.map((task, index) => {
    const noResult = task.status === 'COMPLETE' && task.result === null;
    if (entityId !== undefined && task[`${scope}Id`] !== Number(entityId)) return '';
    if (entityId === undefined && scope !== undefined && task.job !== Number(scope)) return '';
    if (state.taskResult === 'Failed' && task.status !== 'FAILED') return '';
    if (state.taskResult === 'No result' && !noResult) return '';
    if (state.taskType !== 'All' && task.type !== state.taskType) return '';
    const details = iconButton('file-text', 'Details', `go:admin-task:${index}${detailScope}`, { className: 'btn btn-light d-inline-flex align-items-center justify-content-center border-0 p-0 job-details' });
    const warning = noResult ? `<span data-status="WARN" role="img" aria-label="No result" title="No result">${icon('exclamation-triangle-fill')}</span>` : '';
    return `<tr><td><div>${escapeText(task.target)}</div><div class="small text-body-secondary">${task.date}</div><div>${systemStatus(task.status)} ${warning}</div><div class="task-type" data-task-type="${task.type}">${task.type}</div></td><td class="details-cell">${details}</td></tr>`;
  }).join('');
}

function discoveryTaskList(state, scope) {
  const entityTitles = { artist: 'Artist Discovery Tasks', album: 'Album Discovery Tasks' };
  const title = entityTitles[scope] ?? (scope === undefined ? 'All Discovery Tasks' : 'Job Discovery Tasks');
  const resultOptions = ['All', 'Failed', 'No result'];
  const typeOptions = ['All', ...new Set(discoveryTasks.map(task => task.type))];
  return `${topbar('Discovery')}<div class="system-content"><h2 class="h5">${title}</h2><div class="task-filters d-grid gap-2 mb-3">
      ${selectField('Result:', 'taskResult', resultOptions, state.taskResult)}
      ${selectField('Type:', 'taskType', typeOptions, state.taskType)}
    </div>${scope === undefined ? '' : '<button class="btn btn-outline-dark mb-3" type="button" data-action="go:admin-tasks">All Tasks</button>'}
    ${requestState(state) || `<table class="table table-striped align-middle border small system-records discovery-tasks" aria-label="Discovery Tasks"><tbody>${discoveryTaskRows(state)}</tbody></table>`}</div>`;
}

function discoveryTaskDetails(state, index) {
  const status = requestState(state);
  if (status) return `${topbar('Discovery')}<div class="system-content"><h2 class="h5 mb-3">Discovery Task</h2>${status}</div>`;
  const task = discoveryTasks[index];
  const sections = ['Result', 'Raw Requests', 'Raw Responses'].map(label => `<div class="d-flex align-items-center justify-content-between gap-2"><strong>${label}:</strong><button type="button" class="btn btn-outline-dark btn-sm" data-action="sheet:json:${label}:${index}">More</button></div>`).join('');
  return `${topbar('Discovery')}<div class="system-content"><h2 class="h5 mb-3">Discovery Task</h2><dl class="job-progress"><dt>Target:</dt><dd>${escapeText(task.target)}</dd><dt>Status:</dt><dd>${systemStatus(task.status)}</dd><dt>Type:</dt><dd class="task-type" data-task-type="${task.type}">${task.type}</dd></dl><div class="d-grid gap-2">${sections}</div></div>`;
}

function loginServerControl(state) {
  const server = state.server;
  const address = server ? new URL(`${server.protocol}://${server.host}:${server.port}`) : null;
  return `<button type="button" class="btn btn-light login-server-button" data-action="go:server">
    ${icon('globe')}<span><strong>Change server</strong>${address ? `<small>${escapeText(address.origin)}</small>` : ''}</span>${icon('chevron-right')}
  </button>`;
}

function loginScreen(state) {
  return `<div class="container auth-screen">
    <div class="app-brand">${brand}</div>
    <h3>Sign In</h3>
    <form data-form="login" novalidate>
      <div class="alert alert-danger" hidden>
        <strong>Errors</strong>
        <ul class="mb-0"><li>Authentication failed.</li></ul>
      </div>
      <label class="d-block mb-3">Email:<input type="text" name="email" class="form-control"></label>
      <label class="d-block mb-3">Password:<input type="password" name="password" class="form-control"></label>
      <div class="login-button-container"><button type="submit" class="btn btn-primary btn-lg">Login</button></div>
    </form>
    ${androidPreview ? loginServerControl(state) : ''}
  </div>`;
}

function installationScreen() {
  return `<div class="auth mx-auto"><div class="app-brand">${brand}</div><h2>Installation</h2>
    <form data-form="auth" novalidate>
    ${field('Library Folders', 'text', 'folder', '/music', { placeholder: 'Enter full folder path' })}${field('Admin name', 'text', 'name')}
    ${field('Admin email', 'email', 'email')}${field('Admin password', 'password', 'password')}
    ${field('Repeat admin password', 'password', 'confirmation')}${field('Installation secret', 'password', 'secret', '', { placeholder: 'Get from file ~/.pony2/installationSecret.txt' })}
    <button type="submit" class="btn btn-primary btn-lg w-100 mt-2">Install</button>
    </form></div>`;
}

function serverScreen(state) {
  const { protocol, host, port } = state.server ?? { protocol: 'HTTPS', host: '', port: '443' };
  return `<div class="container auth-screen">
    <div class="app-brand">${brand}</div>
    <h3>Server Connection</h3>
    <form data-form="server"><fieldset name="connection">
      <label class="d-block mb-3">Protocol:
        <select class="form-select" name="protocol">
          <option value="HTTPS"${protocol === 'HTTPS' ? ' selected' : ''}>HTTPS</option>
          <option value="HTTP"${protocol === 'HTTP' ? ' selected' : ''}>HTTP</option>
        </select>
      </label>
      <label class="d-block mb-3">Host:<input class="form-control" type="text" name="host" required placeholder="pony.example.org" value="${escapeText(host)}"></label>
      <label class="d-block mb-3">Port:<input class="form-control" type="number" name="port" inputmode="numeric" min="1" max="65535" required value="${escapeText(port)}"></label>
      <button type="submit" class="btn btn-primary btn-lg w-100">Connect</button>
      <output name="verification" class="auth-feedback"></output>
    </fieldset></form></div>`;
}

function mediaScreen(state) {
  const song = tracks[state.current];
  if (!song) return '<p class="quiet">No active media session.</p>';
  return `<figure class="media-preview"><figcaption>Android media controls · Example layout</figcaption><div class="media-card">
    <div class="media-app"><img src="pony.png" width="22" height="22" alt=""> Pony</div>
    <div class="media-info">${albumArt(song.album)}<div>
      <h2 class="h5">${escapeText(song.title)}</h2>
      <p>${escapeText(artists[song.artist].name)}</p><p class="sub">${escapeText(albums[song.album].name)}</p>
    </div></div>
    <label class="seek"><span class="visually-hidden">Playback position</span>
      <input class="form-range" type="range" min="0" max="${song.duration}" value="${state.progress}" style="--seek-fill: ${progressPercent(state.progress, song.duration)}%" data-field="seek">
      <span class="time"><span class="elapsed">${time(state.progress)}</span><span>${time(song.duration)}</span></span>
    </label>
    <div class="media-transport">
      ${state.queue.length > 1 ? iconButton('skip-backward-fill', 'Previous song', 'media-previous') : ''}
      ${inlinePlay(state, state.current, 'transport')}
      ${state.queue.length > 1 ? iconButton('skip-forward-fill', 'Next song', 'media-next') : ''}
    </div></div></figure>`;
}

function editorScreen(state, screen, id) {
  if (screen === 'playlist-edit') {
    const name = id === 'new' ? '' : state.playlists[id]?.name ?? '';
    return `${topbar('Playlists')}<h2>${id === 'new' ? 'Create Playlist' : 'Edit Playlist'}</h2><form data-form="playlist:${id}"><label class="field"><span class="form-label small text-body-secondary">Title</span><input class="form-control control" name="name" value="${escapeText(name)}"><span class="invalid-feedback">must not be blank</span></label>${submit('Save')}</form>`;
  }
  const keepPassword = 'Leave empty to keep old password';
  if (screen === 'profile-edit') return `${topbar('Settings')}<div class="intro"><h2 class="h5">My Profile</h2>${textButton('Generate API Key', 'sheet:key', 'text-button', 'key-fill')}</div><form data-form="profile">${field('Name', 'text', 'name', state.profileName)}${field('Email', 'email', 'email', state.profileEmail)}${field('Old password', 'password', 'oldPassword')}${field('New password', 'password', 'newPassword', '', { placeholder: keepPassword })}${field('Repeat new password', 'password', 'repeatPassword')}${submit('Save')}</form>`;
  if (screen === 'user-edit') {
    const user = id === 'admin' ? { name: state.profileName, email: state.profileEmail, role: 'Admin' } : state.users[id];
    const creating = id === 'new';
    return `${topbar('Users')}<h2 class="h5">${creating ? 'Create User' : 'Edit User'}</h2><form data-form="user:${id}">
      ${field('Name', 'text', 'name', user?.name ?? '', { required: true })}${field('Email', 'email', 'email', user?.email ?? '', { required: true })}
      ${id === 'admin' ? '' : selectField('Role', 'role', ['User', 'Admin'], user?.role ?? 'User')}
      ${field(creating ? 'Password' : 'New password', 'password', 'password', '', { required: creating, placeholder: creating ? '' : keepPassword })}
      ${field(creating ? 'Repeat password' : 'Repeat new password', 'password', 'repeatPassword', '', { required: creating })}${submit('Save')}</form>`;
  }
  if (screen === 'artist-edit') {
    return `${topbar(artists[id].name)}<h2>${escapeText(artists[id].name)}</h2><form data-form="artist:${id}">${selectField('Override Country', 'country', ['None (use discovery)', ...countries], state.artistCountries.get(id))}${submit('Save')}</form>`;
  }
  const releaseTypes = sortedLabels(Object.keys(releaseLabels));
  return `${topbar(albums[id].name, '', 'back', albums[id].year)}<h2>${escapeText(albums[id].name)}</h2><form data-form="album:${id}">${selectField('Override Release Type', 'releaseType', ['None (use discovery)', ...releaseTypes], state.albumTypes.get(id))}${submit('Save')}</form>`;
}

function cropArtistBiographyImage(imageWidth, imageHeight, displayWidth, targetHeight, maxHeight, faces) {
  const originalHeight = displayWidth * imageHeight / imageWidth;
  if (!faces?.length || faces.some(face =>
    ![face.xMin, face.yMin, face.xMax, face.yMax].every(value => Number.isFinite(value) && value >= 0 && value <= 1) ||
    face.xMin >= face.xMax || face.yMin >= face.yMax)) {
    const height = Math.min(maxHeight, originalHeight);
    return { height, top: (originalHeight - height) / 2, width: displayWidth };
  }
  const fadeSpace = Math.min(32, displayWidth * .06, maxHeight * .15);
  const originalFaceTop = Math.min(...faces.map(face => face.yMin)) * originalHeight;
  const originalFaceBottom = Math.max(...faces.map(face => face.yMax)) * originalHeight;
  const scale = Math.min(1, (maxHeight - fadeSpace) / (originalFaceBottom - originalFaceTop));
  const width = displayWidth * scale;
  const fullHeight = originalHeight * scale;
  const faceTop = originalFaceTop * scale;
  const faceBottom = originalFaceBottom * scale;
  const faceHeight = Math.max(...faces.map(face => (face.yMax - face.yMin) * fullHeight));
  const topMargin = Math.min(40, faceHeight * .25, faceTop);
  const bottomMargin = Math.min(32, faceHeight * .20, fullHeight - faceBottom);
  const marginSpace = Math.max(0, maxHeight - (faceBottom - faceTop) - fadeSpace);
  const marginScale = topMargin + bottomMargin > 0 ? Math.min(1, marginSpace / (topMargin + bottomMargin)) : 0;
  const safeTop = faceTop - topMargin * marginScale;
  const safeBottom = faceBottom + bottomMargin * marginScale;
  const height = Math.min(maxHeight, Math.max(Math.min(targetHeight, fullHeight), safeBottom - safeTop + fadeSpace));
  const minTop = Math.max(0, safeBottom + fadeSpace - height);
  const maxTop = Math.min(safeTop, Math.max(0, fullHeight + fadeSpace - height));
  const preferredTop = (safeTop + safeBottom) / 2 - (height - fadeSpace) / 2;
  const top = Math.max(0, Math.min(maxTop, Math.max(minTop, preferredTop)));
  return { height, top, width };
}

function mountBiographyImage(view, faces) {
  const hero = view.querySelector('.biography-image');
  if (!hero) return;
  const image = hero.querySelector('img');

  function resize() {
    const displayWidth = hero.getBoundingClientRect().width;
    const { paddingLeft, paddingRight } = getComputedStyle(view);
    // Calculate the crop width before the scrollbar gutter, as on desktop.
    const width = view.getBoundingClientRect().width - parseFloat(paddingLeft) - parseFloat(paddingRight);
    if (!image.naturalWidth || !displayWidth || width <= 0) return;
    const maxHeight = Math.min(300, window.innerHeight * .38);
    const targetHeight = Math.min(maxHeight, Math.max(180, width * .48));
    const crop = cropArtistBiographyImage(image.naturalWidth, image.naturalHeight, width, targetHeight, maxHeight, faces);
    const scale = Math.min(1, displayWidth / crop.width);
    const scaledWidth = crop.width * scale;
    const top = crop.top * scale;
    const height = Math.min(crop.height, image.naturalHeight * scaledWidth / image.naturalWidth - top);
    image.style.width = `${scaledWidth}px`;
    image.style.top = `${-top}px`;
    hero.style.height = `${height}px`;
    hero.classList.remove('pending');
  }

  const observer = new ResizeObserver(resize);
  function dispose() {
    observer.disconnect();
    window.removeEventListener('resize', resize);
  }

  image.addEventListener('load', resize, { once: true });
  image.addEventListener('error', () => {
    hero.remove();
    dispose();
  }, { once: true });
  if (image.complete && !image.naturalWidth) {
    hero.remove();
    return;
  }
  observer.observe(view);
  window.addEventListener('resize', resize);
  resize();
  return dispose;
}

function similarArtistsSection(ids, example) {
  if (!ids.length) return '';
  const cards = ids.map((id, index) => {
    const artist = artists[id];
    const label = example && index === 0 ? 'The Northern Atmospheric Orchestra and Experimental Collective' : artist.name;
    return `<div class="col"><button class="btn similar-artist" type="button" data-action="go:artist:${id}">${art(artist.avatar ?? artist.artwork, true)}<span class="similar-artist-name">${escapeText(label)}</span></button></div>`;
  }).join('');
  return section('Similar Artists', `<div class="similar-artists-grid row row-cols-2 g-2">${cards}</div>`);
}

function biographyScreen(state, id) {
  const status = requestState(state);
  if (status) return `${topbar('About')}${status}`;
  const artist = artists[id];
  const country = artistCountry(state, id);
  const countryLabel = country ? `<span class="artist-country">${escapeText(country)}${countryFlag(country)}</span>` : '';
  const details = labelList([...artist.genres.map(escapeText), countryLabel]);
  const metadata = details ? `<p class="sub mt-2">${details}</p>` : '';
  const bio = (artist.biographyParagraphs ?? []).map(paragraph => {
    const parts = paragraph.map(({ text, href }) => href
      ? `<a href="${escapeText(href)}" target="_blank" rel="noopener noreferrer">${escapeText(text)}</a>`
      : escapeText(text));
    return `<p>${parts.join('')}</p>`;
  }).join('');
  const example = state.truncationExample === 'example:similar-artists' && id === firstArtistWithAlbums;
  const similarArtists = similarArtistsSection(artist.similarArtists ?? [], example);
  const image = artist.biographyArtwork ? `<div class="biography-image pending rounded mb-3"><img src="${escapeText(artist.biographyArtwork)}" alt="${escapeText(artist.name)}" decoding="async"></div>` : '';
  const preview = Boolean(bio && similarArtists);
  const copy = bio || (similarArtists || artist.spotifyArtistId || artist.biographyLinks?.length ? '' : '<p>No result</p>');
  const text = copy ? `<div class="copy${preview ? ' biography-preview' : ''}">${copy}</div>` : '';
  const toggle = preview ? `<button class="btn btn-link px-0 d-inline-flex align-items-center gap-1 biography-toggle" type="button" aria-expanded="false" hidden><span>Read more</span>${icon('chevron-down')}</button>` : '';
  return `${topbar('About')}<h2>${escapeText(artist.name)}</h2>${metadata}${biographyLinkButtons(artist)}<div class="section">${image}${text}${toggle}${similarArtists}</div>`;
}

function biographyLinkButtons(artist) {
  const links = (artist.biographyLinks ?? []).map(({ type, url }) => {
    const [label, glyph] = biographyLinkSources[type];
    return { label, glyph, url };
  });
  if (artist.spotifyArtistId) links.push({ label: 'Spotify', glyph: 'spotify', url: `https://open.spotify.com/artist/${encodeURIComponent(artist.spotifyArtistId)}` });
  if (!links.length) return '';
  const buttons = links.map(({ label, glyph, url }) => `<a class="btn btn-sm btn-light icon-button" href="${escapeText(url)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeText(label)}" title="${escapeText(label)}">${icon(glyph)}</a>`).join('');
  return `<nav class="biography-links d-flex flex-wrap gap-1 mt-2" aria-label="Artist links">${buttons}</nav>`;
}

function mountBiographyText(view) {
  const preview = view.querySelector('.biography-preview');
  if (!preview) return;
  const toggle = view.querySelector('.biography-toggle');
  const links = preview.querySelectorAll('a');

  function update() {
    const lineHeight = parseFloat(getComputedStyle(preview).lineHeight);
    const canExpand = preview.scrollHeight > lineHeight * 9 + 1;
    const collapsed = canExpand && toggle.getAttribute('aria-expanded') === 'false';
    preview.classList.toggle('collapsed', collapsed);
    for (const link of links) {
      if (collapsed) link.tabIndex = -1;
      else link.removeAttribute('tabindex');
    }
    toggle.hidden = !canExpand;
  }

  toggle.addEventListener('click', () => {
    const expanded = toggle.getAttribute('aria-expanded') === 'false';
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.innerHTML = expanded ? `<span>Show less</span>${icon('chevron-up')}` : `<span>Read more</span>${icon('chevron-down')}`;
    update();
    if (!expanded) {
      const top = preview.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop - 16;
      view.scrollTop = Math.min(view.scrollTop, Math.max(0, top));
    }
  });

  const observer = new ResizeObserver(update);
  observer.observe(preview);
  update();
  return () => observer.disconnect();
}

function renderScreen(state) {
  const [screen, key, index] = state.route.split(':');
  const id = Number(key || 0);
  if (screen === 'library') return libraryScreen(state);
  if (screen === 'search') return searchScreen(state);
  if (screen === 'artist') return artistScreen(state, id);
  if (screen === 'album') return albumScreen(state, id);
  if (screen === 'now') return nowScreen(state);
  if (screen === 'queue') return queueScreen(state);
  if (screen === 'playlist') return playlistScreen(state, key);
  if (screen === 'profile') return profileScreen(state);
  if (screen === 'login') return loginScreen(state);
  if (screen === 'install') return installationScreen();
  if (screen === 'server') return serverScreen(state);
  if (screen === 'media') return mediaScreen(state);
  if (Object.hasOwn(dashboardScreens, screen)) return adminScreen(state, screen);
  if (screen.endsWith('-edit')) return editorScreen(state, screen, screen === 'artist-edit' || screen === 'album-edit' ? id : key);
  if (screen === 'artwork') {
    const status = requestState(state);
    if (status) return `${topbar('Artwork')}${status}`;
    const item = index === 'artist' ? artists[id] : albums[id];
    return `${topbar('Artwork')}<h2>${escapeText(item.name)}</h2><div class="artwork-full">${art(item.avatar ?? item.artwork)}</div>`;
  }
  if (screen === 'artist-likes') {
    const status = requestState(state);
    if (status) return `${topbar('Top Tracks')}${status}`;
    const likes = artistLikes(state, id);
    const name = artists[id].name;
    const rows = likes.songs.map((track, i) => trackRow(state, track, i, 'artist')).join('');
    return `${topbar('Top Tracks')}<h2>${escapeText(name)}</h2><p class="sub">${escapeText(artistLikesStatistics(likes, name))}</p><div class="list-group mt-3">${rows}</div>`;
  }
  if (screen === 'bio') return biographyScreen(state, id);
  if (screen === 'admin-tasks') return discoveryTaskList(state, key);
  if (screen === 'admin-task') return discoveryTaskDetails(state, id);
  if (screen === 'admin-details') return adminJobDetails(state, key, Number(index || 0));
  return libraryScreen(state);
}

function bottomBar(state) {
  const [screen] = state.route.split(':');
  if (['now', 'login', 'install', 'server', 'media', 'artwork'].includes(screen)) return '';
  const track = tracks[state.current];
  const trackTitle = track ? `<button class="btn row-main" type="button" data-action="go:now" aria-haspopup="dialog" aria-label="Open player: ${escapeText(track.title)}">${albumArt(track.album)}<span class="row-body"><strong>${escapeText(track.title)}</strong><small>${escapeText(artists[track.artist].name)}</small></span></button>` : `<div class="row-main"><span class="row-body"><strong>${appTitle}</strong></span></div>`;
  const progress = progressPercent(state.progress, track?.duration);
  return `<div class="bottom"><div class="mini">${trackTitle}
    ${iconButton(state.playing ? 'pause-fill' : 'play-fill', state.playing ? 'Pause' : 'Play', 'transport', { disabled: !track })}${iconButton('skip-forward-fill', 'Next song', 'next', { disabled: !hasNextSong(state) })}
    <div class="mini-progress" style="--progress: ${progress}%" aria-hidden="true"></div></div>
    <nav class="nav bottom-nav" aria-label="Main navigation">${mainTabs.map(([route, glyph, label]) => `<button class="nav-link" type="button" data-action="tab:${route}"${state.tab === route ? ' aria-current="page"' : ''}>${icon(glyph)}${label}</button>`).join('')}</nav></div>`;
}

function trackMenu(state, id, source, index) {
  const track = tracks[id];
  const hasGoToSong = ['queue', 'history', 'artist'].includes(source) || source?.startsWith('playlist-');
  let menu = `${menuRow('play-circle-fill', 'Play next', `insert:${id}`)}${menuRow('plus-circle', 'Add to queue', `queue-add:${id}`)}
    ${menuRow('sign-merge-right', 'Switch queue', `replace-tail:${id}:${source}:${index}`)}${menuRow('plus', 'Create queue', `new-queue:${id}`)}
    ${menuRow('music-note-list', 'Add to playlist', `sheet:pick-playlist:${id}`)}${hasGoToSong ? menuRow('chevron-right', 'Go to song', `go-song:${id}`) : ''}${menuRow('download', 'Download', null)}`;
  if (source === 'queue') {
    menu += menuRow('x-circle', 'Remove song', `queue-remove:${index}`);
  }
  if (source?.startsWith('playlist-') && source !== 'playlist-liked') {
    const playlist = source.slice(9);
    menu += menuRow('x-circle', 'Remove song', `playlist-remove:${playlist}:${index}`);
  }
  return [track.title, menu, albumArt(track.album)];
}

function sheetContents(state, panelId) {
  const [screen, key, extra, index] = state.sheet.split(':');
  const id = Number(key);
  if (screen === 'track') return trackMenu(state, id, extra, Number(index));
  if (screen === 'artist') return [artists[id].name, `${menuRow('broadcast', 'Radio', `radio:${id}`)}${menuRow('shuffle', 'Shuffle', `shuffle:${id}`)}${state.admin && state.config.discovery ? `${menuRow('stars', 'Discovery', `go:admin-tasks:artist:${id}`)}${menuRow('pencil', 'Edit', `go:artist-edit:${id}`)}` : ''}`, artistArt(id)];
  if (screen === 'album') return [albums[id].name, `${menuRow('play-circle-fill', 'Play next', `album-insert:${id}`)}${menuRow('plus-circle', 'Add to queue', `album-add:${id}`)}${menuRow('sign-merge-right', 'Switch queue', `album-replace:${id}`)}${menuRow('plus', 'Create queue', `album-new:${id}`)}${menuRow('music-note-list', 'Add to playlist', `sheet:pick-playlist:album:${id}`)}${menuRow('download', 'Download', null)}${state.admin && state.config.discovery ? `${menuRow('stars', 'Discovery', `go:admin-tasks:album:${id}`)}${menuRow('pencil', 'Edit', `go:album-edit:${id}`)}` : ''}`, albumArt(id)];
  if (screen === 'modes') return ['Playback mode', Object.entries(modes).map(([mode, [glyph, title]]) => menuRow(glyph, title, `mode:${mode}`, state.mode === mode ? 'Selected' : '')).join('')];
  if (screen === 'filters') return ['Filters and sorting', artistFilterSheet(state, panelId)];
  if (screen === 'artist-filter-picker') return ['Filter', artistFilterPicker(state, panelId)];
  if (screen === 'album-sort') return ['Sort albums', ['Sort by year (new first)', 'Sort by year (old first)', 'Sort by name', 'Sort by update'].map((name, i) => menuRow('sort-alpha-down', name, `album-sort:${i}`, state.albumSort === i ? 'Selected' : '')).join('')];
  if (screen === 'playlist-genres') {
    const songs = playlistSongs(state, key);
    const genres = new Map();
    for (const id of songs) {
      const genre = trackGenre(id);
      genres.set(genre, (genres.get(genre) ?? 0) + 1);
    }
    const options = sortedLabels([...genres.keys()]).map(genre =>
      menuRow('filter', `${genre} (${genres.get(genre)})`, `playlist-genre:${encodeURIComponent(genre)}`));
    return ['Genre', menuRow('filter', `All Genres (${songs.length})`, 'playlist-genre:') + options.join('')];
  }
  if (screen === 'playlist') return [state.playlists[key].name, `${menuRow('pencil', 'Edit', `go:playlist-edit:${key}`)}${menuRow('trash', 'Delete', `playlist-delete:${key}`, '', 'danger')}`];
  if (screen === 'pick-playlist') {
    const selection = key === 'album' ? `album:${extra}` : key;
    const options = Object.entries(state.playlists).map(([id, playlist]) => `<option value="${id}"${id === state.playlistTarget ? ' selected' : ''}>${escapeText(playlist.name)}</option>`).join('');
    return ['Select Playlist', `<form data-form="playlist-add"><input type="hidden" name="songs" value="${selection}"><label class="field"><span class="form-label small text-body-secondary">Playlist</span><select class="form-select control" name="playlist"${options ? '' : ' disabled'}>${options}</select></label><div class="form-actions">${textButton('Cancel', 'dismiss')}${textButton('New Playlist', `new-playlist-with:${selection}`)}<button type="submit" class="btn btn-primary primary"${options ? '' : ' disabled'}>Add Song</button></div></form>`];
  }
  if (screen === 'key') return ['OpenSubsonic API Key', `<textarea class="form-control" aria-label="OpenSubsonic API Key" readonly>pony-demo-key</textarea><div class="form-actions">${textButton('Cancel', 'dismiss')}${navigator.clipboard?.writeText ? textButton('Copy', 'copy-key', 'primary') : ''}</div>`];
  if (screen === 'json') {
    const task = discoveryTasks[Number(extra)];
    const data = key === 'Result' ? task.result : key === 'Raw Requests' ? { query: task.target } : task.result;
    return [key, `<pre class="notice">${escapeText(JSON.stringify(data, null, 2))}</pre>`];
  }
  return ['Actions', ''];
}

function sheetBody(state, panel) {
  const [title, content, image = ''] = sheetContents(state, panel.id);
  return `<div class="offcanvas-header sheet-heading gap-2">${image}<h3 class="offcanvas-title h5 flex-grow-1" id="${panel.id}-sheet-title">${escapeText(title)}</h3><button type="button" class="btn-close" data-action="dismiss" aria-label="Close"></button></div><div class="offcanvas-body">${content}</div>`;
}

const sortTitles = { name: 'Name', recent: 'Recently updated' };
const mockServerKey = 'pony.mobileMockup.server';
function savedMockServer() {
  if (!androidPreview) return null;
  try { return JSON.parse(localStorage.getItem(mockServerKey)); } catch { return null; }
}
const simulatedFailures = new Set(previewParams.getAll('fail'));
const historyStatus = previewParams.get('history');
const requestedState = previewParams.get('state') ?? historyStatus;
const previewState = ['ready', 'loading', 'error'].includes(requestedState) ? requestedState : 'ready';
const partialHistoryPreview = historyStatus === 'partial';
const phoneLayout = matchMedia('(max-width: 680px), (max-width: 1000px) and (pointer: coarse)');
const storedMobileTheme = () => {
  try { return localStorage.getItem('pony.mobileMockup.theme'); } catch { return null; }
};
const preferredTheme = () => storedMobileTheme() ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

function demoState(theme, queue = seededTracks.slice(0, 5)) {
  const current = queue[0] ?? null;
  const ages = ['2m', '1h', '1d', '1d', '2d'];
  if (partialHistoryPreview) ages.push('3d', '4d');
  return {
    theme, previewState, server: savedMockServer(), route: 'library', tab: 'library', back: [], tabScrollPositions: new Map(), sheet: '', current, queueIndex: current === null ? -1 : 0, selectedSong: null,
    queue, originalQueue: null, playing: current !== null, progress: Math.floor((tracks[current]?.duration ?? 0) / 3), mode: 'NORMAL',
    playedSongs: seededTracks.slice(0, ages.length).map((id, index) => ({ id, age: ages[index] })),
    unloadedHistoryCount: partialHistoryPreview ? 1_420 - ages.length : 0,
    liked: new Set(seededTracks.slice(0, 4)), favoriteOrder: null, libraryTab: 'artists', query: '',
    artistFilter: 'all', artistSort: 'name', albumSort: 0, initialArtistScrollPending: true, albumScrollPositions: new Map(),
    playlistGenre: '', pendingSongs: [], truncationExample: '',
    playlists: { mix: { name: 'Evening Mix', songs: seededTracks.slice(0, 3) }, focus: { name: 'Focus', songs: seededTracks.slice(3, 6) } },
    playlistCounter: 0, profileName: 'Demo User', profileEmail: 'demo@example.invalid', admin: true, jobs: new Map(),
    users: { anna: { name: 'Anna', email: 'anna@example.invalid', role: 'User' } }, userCounter: 0,
    artistCountries: new Map(), albumTypes: new Map(),
    config: { folder: '/music', discovery: true, url: 'https://llm.example.invalid', model: 'pony-model', key: '' },
    playlistTarget: '', logLevel: 'INFO', taskResult: 'All', taskType: 'All', notifications: [], scroll: 0, sheetOrigin: '',
  };
}

function go(state, route, reset = false) {
  if (reset) state.back = [];
  else if (state.route !== route) state.back.push({ route: state.route, tab: state.tab, scroll: state.scroll, selectedSong: state.selectedSong, libraryTab: state.libraryTab });
  setRoute(state, route);
}

function tabScrollKey(state) {
  return state.route === 'library' ? `library:${state.libraryTab}` : state.route;
}

function setRoute(state, route) {
  if (state.route !== route && ['library', 'search'].includes(state.route)) {
    state.tabScrollPositions.set(tabScrollKey(state), state.scroll);
  }
  if (route !== 'playlist-edit:new') state.pendingSongs = [];
  state.route = route;
  state.selectedSong = null;
  if (mainTabs.some(([tab]) => tab === route)) state.tab = route;
  if (route.startsWith('playlist:')) state.playlistGenre = '';
  state.sheet = '';
  state.scroll = state.albumScrollPositions.get(route) ?? 0;
}

function back(state) {
  state.sheet = '';
  state.pendingSongs = [];
  const previous = state.back.pop();
  if (previous) Object.assign(state, previous);
  else go(state, 'library', true);
}

function parentRoute(route) {
  const [screen, id, scope, entityId] = route.split(':');
  switch (screen) {
    case 'artist':
      return 'library:artists';
    case 'album':
      return `artist:${albums[id].artist}`;
    case 'artist-likes':
    case 'artist-edit':
    case 'bio':
      return `artist:${id}`;
    case 'artwork':
      return scope === 'artist' ? `artist:${id}` : `album:${id}`;
    case 'album-edit':
      return `album:${id}`;
    case 'playlist':
      return 'library:playlists';
    case 'playlist-edit':
      return id === 'new' ? 'library:playlists' : `playlist:${id}`;
    case 'profile-edit':
    case 'scanning':
    case 'discovery':
    case 'log':
    case 'users':
    case 'settings':
      return 'profile';
    case 'user-edit':
      return 'users';
    case 'admin-details':
      return id;
    case 'admin-tasks':
      if (scope !== undefined) return `${id}:${scope}`;
      return id === undefined ? 'discovery' : `admin-details:discovery:${id}`;
    case 'admin-task':
      return ['admin-tasks', scope, entityId].filter(part => part !== undefined).join(':');
    default:
      return 'library';
  }
}

function goToParent(state) {
  const parent = parentRoute(state.route);
  const libraryTab = parent.startsWith('library:') ? parent.slice('library:'.length) : undefined;
  const route = libraryTab ? 'library' : parent;
  const parentIndex = state.back.findLastIndex(entry =>
    entry.route === route && (libraryTab === undefined || entry.libraryTab === libraryTab));
  if (parentIndex === -1) {
    setRoute(state, route);
  } else {
    state.back.length = parentIndex + 1;
    back(state);
  }
  if (libraryTab) state.libraryTab = libraryTab;
}

function playTrack(state, index) {
  const id = state.queue[index];
  if (id === undefined) return;
  state.queueIndex = index;
  state.current = id;
  state.progress = 0;
  state.playing = true;
  state.playedSongs.unshift({ id, age: '0s' });
  if (androidPreview && state.mode === 'RADIO') {
    if (state.queue.length - index - 1 <= radioBatchSize) appendNativeRadioSongs(state);
  } else if (index === state.queue.length - 1 && (state.mode === 'SHUFFLE' || state.mode === 'RADIO')) {
    state.queue.push(...songsForMode(state));
  }
}

function appendNativeRadioSongs(state) {
  for (let batch = 0; batch < 5; batch++) state.queue.push(...songsForMode(state, radioBatchSize));
}

function hasNextSong(state) {
  if (state.mode === 'REPEAT_ONE' && state.current !== null) return true;
  if (state.mode === 'REPEAT_ALL') return state.queue.length > 0;
  return state.queueIndex + 1 < state.queue.length;
}

function shuffleSongs(ids) {
  for (let index = ids.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [ids[index], ids[other]] = [ids[other], ids[index]];
  }
  return ids;
}

function songsForMode(state, limit = radioBatchSize) {
  const original = state.originalQueue ?? state.queue;
  if (state.mode === 'RADIO') {
    const genres = new Set(original.map(trackGenre).filter(Boolean));
    const matching = [];
    const other = [];
    for (const track of tracks) {
      if (track.id === state.current) continue;
      const group = genres.has(trackGenre(track.id)) ? matching : other;
      group.push(track.id);
    }
    const selection = shuffleSongs(matching).slice(0, limit);
    if (selection.length === limit) return selection;
    return selection.concat(shuffleSongs(other).slice(0, limit - selection.length));
  }
  const shuffled = [...new Set(original)].filter(id => id !== state.current);
  if (!shuffled.length && original.length) return [original[0]];
  return shuffleSongs(shuffled);
}

function changeMode(state, mode) {
  if (state.mode === mode) return;
  state.mode = mode;
  if (mode === 'SHUFFLE' || mode === 'RADIO') {
    state.originalQueue ??= state.queue.slice();
    if (!state.originalQueue.length) return;
    if (androidPreview && mode === 'RADIO') {
      state.queue = state.current === null ? [] : [state.current];
      appendNativeRadioSongs(state);
    } else {
      const next = songsForMode(state, state.current === null ? radioBatchSize : radioBatchSize - 1);
      state.queue = state.current === null ? next : [state.current, ...next];
    }
  } else if (state.originalQueue) {
    state.queue = state.originalQueue;
    state.originalQueue = null;
    if (state.current !== null && !state.queue.includes(state.current)) state.queue.unshift(state.current);
  } else {
    return;
  }
  state.queueIndex = state.current === null ? -1 : state.queue.indexOf(state.current);
}

function chooseTracks(state, ids, mode = state.mode, index = 0) {
  if (!ids.length) return;
  state.queue = [...ids];
  state.originalQueue = null;
  state.mode = 'NORMAL';
  playTrack(state, index);
  changeMode(state, mode);
}

function albumTracks(album) {
  return tracksByAlbum[album];
}

function artistTracks(artist, order) {
  return sortedAlbums(artists[artist], order).flatMap(albumTracks);
}

function playbackSelection(state, id, source, index) {
  if (source === 'queue') return { songs: state.queue, index };
  if (source === 'history') return { songs: state.history.songs.map(entry => entry.id), index };
  if (source?.startsWith('playlist-')) {
    const entries = playlistSongs(state, source.slice(9)).map((trackId, position) => ({ trackId, position }));
    const visible = entries.filter(entry => !state.playlistGenre || trackGenre(entry.trackId) === state.playlistGenre);
    return { songs: visible.map(entry => entry.trackId), index: visible.findIndex(entry => entry.position === index) };
  }
  if (source === 'now') return { songs: [id], index: 0 };
  const artistId = tracks[id].artist;
  const fromArtist = artistTracks(artistId, state.albumSort);
  if (source === 'artist') {
    return { songs: [...artistLikes(state, artistId).songs, ...fromArtist], index };
  }
  return { songs: fromArtist, index: fromArtist.indexOf(id) };
}

function moveSong(songs, from, offset) {
  const to = from + offset;
  if (to >= 0 && to < songs.length) songs.splice(to, 0, songs.splice(from, 1)[0]);
}

function notify(state, title, message, kind = 'success') {
  state.notifications.push({ title, message, kind });
}

function applyAction(state, action, startJob) {
  const [key, value, extra, last] = action.split(':');
  const id = Number(value);
  if (key === 'go') return go(state, action.slice(key.length + 1));
  if (key === 'tab') {
    if (state.route === value) return;
    if (value === 'profile') return go(state, value);
    go(state, value, true);
    state.scroll = state.tabScrollPositions.get(tabScrollKey(state)) ?? 0;
    return;
  }
  if (key === 'filter-artists') {
    state.libraryTab = 'artists';
    state.artistFilter = `${value}:${decodeURIComponent(extra)}`;
    return go(state, 'library', true);
  }
  if (key === 'go-song') {
    go(state, `album:${tracks[id].album}`);
    state.selectedSong = id;
    return;
  }
  if (key === 'back') return goToParent(state);
  if (key === 'sheet') {
    if (value === 'key' && simulatedFailures.has('api-key')) {
      notify(state, 'Generate API Key', 'OpenSubsonic API key could not be generated.', 'error');
    } else {
      if (value === 'pick-playlist') state.playlistTarget = '';
      if (value === 'filters') {
        state.artistFilterDraft = state.artistFilter;
        state.artistSortDraft = sortTitles[state.artistSort];
      }
      state.sheet = action.slice(6);
    }
    return;
  }
  if (key === 'artist-filter' || key === 'reset-artist-filter') {
    state.artistFilterDraft = key === 'artist-filter' ? decodeURIComponent(value) : 'all';
    state.sheet = 'filters';
    return;
  }
  state.sheet = '';
  if (key === 'theme') {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    if (phoneLayout.matches) {
      try { localStorage.setItem('pony.mobileMockup.theme', state.theme); } catch {}
    }
  }
  if (key === 'lib') {
    if (state.libraryTab === value) return;
    state.tabScrollPositions.set(tabScrollKey(state), state.scroll);
    state.libraryTab = value;
    state.scroll = state.tabScrollPositions.get(tabScrollKey(state)) ?? 0;
  }
  if (key === 'clear-filter') {
    state.artistFilter = 'all';
    state.scroll = 0;
  }
  if (key === 'clear-artist-sort') {
    state.artistSort = 'name';
    state.scroll = 0;
  }
  if (key === 'album-sort' && state.albumSort !== id) {
    state.albumSort = id;
    state.scroll = 0;
  }
  if (key === 'transport' && state.current !== null) state.playing = !state.playing;
  if (key === 'media-previous' || key === 'media-next') {
    const index = state.queueIndex + (key === 'media-next' ? 1 : -1);
    const count = state.queue.length;
    const repeatAll = state.mode !== 'REPEAT_ONE' && (state.mode !== 'NORMAL' || state.queueIndex < count - 1);
    if (count > 1 && (repeatAll || (index >= 0 && index < count))) playTrack(state, (index + count) % count);
    return;
  }
  if (key === 'next' && hasNextSong(state)) {
    if (state.mode === 'REPEAT_ONE' && state.current !== null) playTrack(state, state.queueIndex);
    else if (state.mode === 'REPEAT_ALL') playTrack(state, (state.queueIndex + 1) % state.queue.length);
    else playTrack(state, state.queueIndex + 1);
  }
  if (key === 'previous' && state.current !== null) {
    if (state.progress > 3) state.progress = 0;
    else if (state.queueIndex > 0) playTrack(state, state.queueIndex - 1);
    else if (state.mode === 'REPEAT_ALL') playTrack(state, state.queue.length - 1);
    else state.progress = 0;
  }
  if (key === 'play' || key === 'album-play') {
    const albumPlay = key === 'album-play';
    const trackId = albumPlay ? albumTracks(id)[0] : id;
    if (trackId === undefined) return;
    if (state.current === trackId) state.playing = !state.playing;
    else {
      const selection = playbackSelection(state, trackId, albumPlay ? 'album' : extra, Number(last));
      chooseTracks(state, selection.songs, state.mode, selection.index);
    }
  }
  if (key === 'queue-play') {
    if (state.queueIndex === id) state.playing = !state.playing;
    else playTrack(state, id);
  }
  if (key === 'artist-play') {
    const songs = artistTracks(id, state.albumSort);
    if (state.current === songs[0] && state.playing) state.playing = false;
    else chooseTracks(state, songs);
  }
  if (key === 'shuffle' || key === 'radio') chooseTracks(state, artistTracks(id, state.albumSort), key.toUpperCase());
  if (key === 'mode') changeMode(state, value);
  if (key === 'like') {
    const liked = state.liked.has(id);
    if (simulatedFailures.has('favorites')) {
      notify(state, 'Playlists', liked ? 'Could not remove song from favorites!' : 'Could not add song to favorites!', 'error');
    } else if (liked) {
      state.liked.delete(id);
      if (state.favoriteOrder) state.favoriteOrder = state.favoriteOrder.filter(song => song !== id);
    } else {
      state.liked.add(id);
      state.favoriteOrder?.push(id);
    }
  }
  if (key === 'queue-add' || key === 'album-add') state.queue.push(...(key === 'album-add' ? albumTracks(id) : [id]));
  if (key === 'insert' || key === 'album-insert') state.queue.splice(state.queueIndex + 1, 0, ...(key === 'album-insert' ? albumTracks(id) : [id]));
  if (key === 'replace-tail' || key === 'album-replace') {
    const firstSong = key === 'album-replace' ? albumTracks(id)[0] : id;
    if (firstSong === undefined) return;
    const selection = playbackSelection(state, firstSong, extra, Number(last));
    const tail = selection.songs.slice(selection.index);
    changeMode(state, 'NORMAL');
    if (state.current === null) chooseTracks(state, tail, 'NORMAL');
    else state.queue.splice(state.queueIndex + 1, Infinity, ...tail);
  }
  if (key === 'new-queue' || key === 'album-new') {
    const replacement = key === 'album-new' ? albumTracks(id) : [id];
    if (replacement[0] === state.current) {
      state.queue = replacement.slice();
      state.queueIndex = 0;
      state.originalQueue = null;
      state.mode = 'NORMAL';
    } else {
      chooseTracks(state, replacement, 'NORMAL');
    }
  }
  if (key === 'queue-remove') {
    const [removed] = state.queue.splice(id, 1);
    if (state.originalQueue?.includes(removed)) state.originalQueue.splice(state.originalQueue.indexOf(removed), 1);
    if (id === state.queueIndex) {
      state.queueIndex = -1;
      state.current = null;
      state.progress = 0;
      state.playing = false;
    } else if (id < state.queueIndex) {
      state.queueIndex--;
    }
  }
  if (key === 'playlist-genre') state.playlistGenre = decodeURIComponent(value);
  if (key === 'playlist-play') chooseTracks(state, playlistSongs(state, value).filter(track => !state.playlistGenre || trackGenre(track) === state.playlistGenre));
  if (key === 'playlist-remove') state.playlists[value].songs.splice(Number(extra), 1);
  if (key === 'new-playlist-with') { state.pendingSongs = value === 'album' ? albumTracks(Number(extra)).slice() : [id]; go(state, 'playlist-edit:new'); }
  if (key === 'playlist-delete') {
    if (!window.confirm('Are you sure to delete selected playlist?')) return;
    delete state.playlists[value];
    state.libraryTab = 'playlists';
    go(state, 'library', true);
    notify(state, 'Playlists', 'Playlist deleted.');
  }
  if (key === 'job') startJob(value);
}

function applyForm(state, form, startJob) {
  const values = new FormData(form);
  const [type, key] = form.dataset.form.split(':');
  state.sheet = '';
  if (type === 'login' && state.previewState === 'error') return false;
  if (type === 'auth' || type === 'login') { go(state, 'library', true); return; }
  if (type === 'filters') {
    state.artistFilter = state.artistFilterDraft;
    state.artistSort = Object.keys(sortTitles).find(id => sortTitles[id] === values.get('order')) ?? 'name';
    state.scroll = 0;
    return;
  }
  if (type === 'playlist-add') {
    const target = values.get('playlist');
    const selection = values.get('songs');
    const [source, albumId] = selection.split(':');
    if (simulatedFailures.has('playlist-add')) {
      state.sheet = `pick-playlist:${selection}`;
      state.playlistTarget = target;
      notify(state, 'Playlists', 'Could not add song to playlist!', 'error');
    } else {
      state.playlists[target].songs.push(...(source === 'album' ? albumTracks(Number(albumId)) : [Number(source)]));
    }
    return;
  }
  if (type === 'playlist') {
    const name = values.get('name').trim();
    if (!name) {
      const title = form.elements.namedItem('name');
      title.classList.add('is-invalid');
      title.setAttribute('aria-invalid', 'true');
      form.querySelector('.invalid-feedback').classList.add('d-block');
      title.focus();
      return false;
    }
    const id = key === 'new' ? `demo-${++state.playlistCounter}` : key;
    state.playlists[id] = { name, songs: key === 'new' ? state.pendingSongs : state.playlists[id].songs };
    const creatingFromSong = key === 'new' && state.pendingSongs.length > 0;
    state.pendingSongs = [];
    if (creatingFromSong || key !== 'new') return back(state);
    state.libraryTab = 'playlists';
    go(state, 'playlist:' + id, true);
    state.back.push({ route: 'library', tab: 'library', scroll: 0, selectedSong: null, libraryTab: 'playlists' });
  }
  if (type === 'profile') {
    state.profileName = values.get('name').trim() || state.profileName;
    state.profileEmail = values.get('email').trim() || state.profileEmail;
    back(state);
  }
  if (type === 'settings') {
    const folder = values.get('folder');
    const folderChanged = folder !== state.config.folder;
    state.config = { folder, discovery: values.has('discovery'), url: values.get('url'), model: values.get('model'), key: values.get('key') };
    if (folderChanged) {
      notify(state, 'Settings', 'Updated!');
      if (window.confirm('Library folders updated. Do you want to start scan now?')) startJob('scanning');
    }
    back(state);
  }
  if (type === 'artist' || type === 'album') {
    const overrides = type === 'artist' ? state.artistCountries : state.albumTypes;
    const value = values.get(type === 'artist' ? 'country' : 'releaseType');
    if (value === 'None (use discovery)') overrides.delete(Number(key));
    else overrides.set(Number(key), value);
    return back(state);
  }
  if (type === 'user') {
    const name = values.get('name').trim();
    const email = values.get('email').trim();
    if (key === 'admin') {
      state.profileName = name;
      state.profileEmail = email;
    } else {
      const id = key === 'new' ? `user-${++state.userCounter}` : key;
      state.users[id] = { name, email, role: values.get('role') };
    }
    back(state);
  }
}

function createPhone(panel, regularState) {
  let state = regularState;
  panel.insertAdjacentHTML('beforeend', `
    <div class="phone-content d-flex flex-column flex-grow-1"></div>
    <section class="offcanvas offcanvas-bottom player-panel" tabindex="-1" aria-label="Now Playing"></section>
    <section class="offcanvas offcanvas-bottom sheet" tabindex="-1" aria-labelledby="${panel.id}-sheet-title"></section>
  `);
  const [base, player, sheet] = panel.children;
  const playerOffcanvas = new bootstrap.Offcanvas(player, { scroll: true, backdrop: false });
  const sheetOffcanvas = new bootstrap.Offcanvas(sheet, { scroll: true });
  const activeSurface = () => state.route === 'now' ? player : base;
  const scrollContainer = () => activeSurface().querySelector('.queue-list, .library-scroll') ?? activeSurface().querySelector('.view');
  const notifications = document.createElement('div');
  notifications.className = 'toast-top-right toast-container';
  panel.append(notifications);
  let renderedSheet = '';
  let sheetFocus = '';
  let dismissedSheet = '';
  let dismissedPlayer = false;
  let pickerClosing;
  let artistList;
  let disposeBiographyImage;
  let disposeBiographyText;

  function focusControl(surface, action) {
    [...surface.querySelectorAll('[data-action]')].find(control => control.dataset.action === action)?.focus({ preventScroll: true });
  }

  function isOpen(element) {
    return element.matches('.show, .showing, .hiding');
  }

  function closeArtistFilterPicker(action) {
    if (pickerClosing) return;
    const picker = sheet.querySelector('.artist-filter-picker');
    const finish = () => {
      pickerClosing?.cancel();
      pickerClosing = undefined;
      sheet.classList.remove('artist-filter-picker-closing');
      if (state.sheet !== 'artist-filter-picker' || !picker.isConnected) return;
      if (action) applyAction(state, action, startJob);
      else state.sheet = 'filters';
      render();
    };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return finish();

    picker.querySelector('[data-field="filter-search"]').blur();
    sheet.classList.add('artist-filter-picker-closing');
    pickerClosing = sheet.animate(
      [{ transform: getComputedStyle(sheet).transform }, { transform: 'translateY(100%)' }],
      { duration: 300, easing: 'ease-in-out', fill: 'forwards' },
    );
    pickerClosing.finished.then(finish, finish);
  }

  function syncOffcanvas() {
    const playing = state.route === 'now';
    const hasSheet = Boolean(state.sheet);
    if (state.sheet !== 'artist-filter-picker') pickerClosing?.cancel();
    base.inert = playing || hasSheet || isOpen(player) || isOpen(sheet);
    player.inert = hasSheet || isOpen(sheet);
    if (!player.matches('.showing, .hiding')) {
      if (playing) playerOffcanvas.show();
      else playerOffcanvas.hide();
    }
    if (!sheet.matches('.showing, .hiding')) {
      if (hasSheet) sheetOffcanvas.show();
      else sheetOffcanvas.hide();
    }
  }

  player.addEventListener('shown.bs.offcanvas', () => {
    syncOffcanvas();
    if (state.route === 'now' && !state.sheet) focusControl(player, 'close-now');
  });
  player.addEventListener('hide.bs.offcanvas', event => {
    if (player.classList.contains('showing')) {
      event.preventDefault();
      return;
    }
    dismissedPlayer = state.route === 'now';
  });
  player.addEventListener('hidden.bs.offcanvas', () => {
    if (dismissedPlayer && state.route === 'now') {
      back(state);
      render('go:now');
    } else {
      syncOffcanvas();
    }
  });
  sheet.addEventListener('shown.bs.offcanvas', () => {
    syncOffcanvas();
    if (state.sheet) focusControl(sheet, 'dismiss');
  });
  sheet.addEventListener('hide.bs.offcanvas', event => {
    if (sheet.classList.contains('showing')) {
      event.preventDefault();
      return;
    }
    if (state.sheet === 'artist-filter-picker') {
      event.preventDefault();
      closeArtistFilterPicker();
      return;
    }
    dismissedSheet = state.sheet;
  });
  sheet.addEventListener('hidden.bs.offcanvas', () => {
    if (state.sheet === dismissedSheet) state.sheet = '';
    if (!state.sheet) {
      sheet.replaceChildren();
      renderedSheet = '';
    }
    syncOffcanvas();
    if (!state.sheet) {
      focusControl(activeSurface(), sheetFocus || state.sheetOrigin);
      state.sheetOrigin = '';
      sheetFocus = '';
    }
  });

  function showNotifications() {
    for (const { title, message, kind } of state.notifications.splice(0)) {
      const toast = document.createElement('div');
      toast.className = `ngx-toastr toast-${kind}`;
      toast.setAttribute('role', kind === 'error' ? 'alert' : 'status');
      toast.innerHTML = `<div class="toast-title">${escapeText(title)}</div><div class="toast-message">${escapeText(message)}</div>`;
      const timer = setTimeout(() => toast.remove(), 1500);
      toast.addEventListener('click', () => {
        clearTimeout(timer);
        toast.remove();
      });
      notifications.prepend(toast);
    }
  }

  function startJob(type) {
    if (state.jobs.get(type) === 'STARTED') return;
    const scan = type === 'scanning';
    if (scan && state.jobs.get('discovery') === 'STARTED') {
      if (!window.confirm('Starting a scan will stop current discovery process. Do you want to continue?')) return;
      state.jobs.set('discovery', 'INTERRUPTED');
      notify(state, 'Discovery Job', 'Interrupted!', 'warning');
    }
    if (!scan && state.jobs.get('scanning') === 'STARTED') return;
    state.jobs.set(type, 'STARTED');
    const jobState = state;
    setTimeout(() => {
      if (jobState.jobs.get(type) !== 'STARTED') return;
      const failed = simulatedFailures.has(type);
      jobState.jobs.set(type, failed ? 'FAILED' : 'COMPLETE');
      if (['login', 'install'].includes(jobState.route)) return;
      notify(jobState, scan ? 'Scan Job' : 'Discovery Job', failed ? 'Failed!' : 'Complete!', failed ? 'error' : 'success');
      if (jobState !== state) return;
      if ((state.route === type || state.route === `admin-details:${type}:0`) && !state.sheet) {
        state.scroll = scrollContainer().scrollTop;
        render();
      } else {
        showNotifications();
      }
    }, 1100);
  }

  function centerRow(scroller, row) {
    if (!row) return;
    const rowBounds = row.getBoundingClientRect();
    const viewportBounds = scroller.getBoundingClientRect();
    const header = scroller.querySelector(':scope > .topbar:has(> .topbar-back)');
    const top = header?.getBoundingClientRect().bottom ?? viewportBounds.top;
    scroller.scrollTop += (rowBounds.top + rowBounds.bottom - top - viewportBounds.bottom) / 2;
  }

  function updateCurrentSongButton(view, scroller, currentRow) {
    const button = view.querySelector('.scroll-to-current-song');
    const row = currentRow?.getBoundingClientRect();
    const viewport = scroller.getBoundingClientRect();
    if (!row || (row.bottom > viewport.top && row.top < viewport.bottom)) {
      button?.remove();
    } else if (!button) {
      view.insertAdjacentHTML('beforeend', '<span class="scroll-to-current-song"><button type="button" class="btn btn-outline-dark btn-sm" data-action="show-current-song">Show current song</button></span>');
    }
  }

  function render(focusAction = '', centerCurrentSong = false, scrollToSimilarArtists = false) {
    panel.dataset.bsTheme = state.theme;
    panel.dataset.screen = state.route.split(':')[0];
    const label = panel.previousElementSibling;
    label.dataset.theme = state.theme;
    label.innerHTML = `<span></span> ${state.theme === 'dark' ? 'Dark theme' : 'Light theme'}`;
    const surface = activeSurface();
    const previousView = surface.querySelector(':scope > .view');
    const samePreview = (previousView?.dataset.example ?? '') === state.truncationExample;
    const showLibrary = state.route === 'library';
    const showHistory = showLibrary && state.libraryTab === 'history';
    if (showHistory && (!samePreview || previousView?.dataset.libraryTab !== 'history')) {
      state.history = { songs: state.playedSongs.slice(0, 300), totalCount: state.playedSongs.length + state.unloadedHistoryCount };
    }
    const screenChanged = surface === base && previousView !== null && previousView.dataset.route !== state.route;
    const keepForm = samePreview && previousView?.dataset.route === state.route && previousView.querySelector('form');
    const view = keepForm ? previousView : document.createElement('div');
    if (!keepForm) {
      view.className = surface === player ? 'view offcanvas-body' : 'view';
      view.dataset.route = state.route;
      view.dataset.screen = panel.dataset.screen;
      if (showLibrary) view.dataset.libraryTab = state.libraryTab;
      if (state.truncationExample) view.dataset.example = state.truncationExample;
      view.innerHTML = renderScreen(state);
    }
    const formSubmit = view.querySelector('form button[type="submit"]');
    if (formSubmit?.form.dataset.form === 'server') {
      updateVerification(formSubmit.form);
    } else if (formSubmit?.form.dataset.form === 'login') {
      formSubmit.form.firstElementChild.hidden = state.previewState !== 'error';
    } else if (formSubmit) {
      formSubmit.form.querySelector(':scope > .request-state')?.remove();
      formSubmit.disabled = state.previewState === 'loading';
      formSubmit.insertAdjacentHTML('beforebegin', requestState(state));
    }
    view.classList.toggle('fade', screenChanged);
    view.classList.toggle('show', screenChanged);
    surface.replaceChildren(view);
    if (surface === base) {
      const biographyArtist = view.dataset.screen === 'bio' ? artists[Number(state.route.split(':')[1])] : undefined;
      base.insertAdjacentHTML('beforeend', bottomBar(state));
      artistList?.dispose();
      artistList = showLibrary ? mountArtistList(state, view.querySelector('.library-scroll')) : undefined;
      disposeBiographyImage?.();
      disposeBiographyImage = biographyArtist ? mountBiographyImage(view, biographyArtist.biographyFaces) : undefined;
      disposeBiographyText?.();
      disposeBiographyText = mountBiographyText(view);
    }
    const sheetKey = state.sheet === 'filters' ? `filters:${state.artistFilterDraft}` : state.sheet;
    if (sheetKey && sheetKey !== renderedSheet) {
      const previousSheet = renderedSheet;
      sheet.innerHTML = sheetBody(state, panel);
      renderedSheet = sheetKey;
      if (sheet.classList.contains('show')) {
        const focusAction = previousSheet === 'artist-filter-picker' && state.sheet === 'filters'
          ? 'sheet:artist-filter-picker'
          : previousSheet.startsWith('filters:') && state.sheet === 'filters' ? 'reset-artist-filter' : 'dismiss';
        focusControl(sheet, focusAction);
      }
    }
    const scroller = scrollContainer();
    scroller.scrollTop = state.scroll;
    const trackList = view.querySelector('.reorderable-track-list');
    if (trackList?.children.length > 1) {
      mountTrackReorder(trackList, (from, to) => {
        state.scroll = scroller.scrollTop;
        if (state.route === 'queue') {
          moveSong(state.queue, from, to - from);
          if (state.queueIndex === from) state.queueIndex = to;
          else if (from < state.queueIndex && state.queueIndex <= to) state.queueIndex--;
          else if (to <= state.queueIndex && state.queueIndex < from) state.queueIndex++;
        } else {
          const id = state.route.split(':')[1];
          const songs = playlistSongs(state, id);
          moveSong(songs, from, to - from);
          if (id === 'liked') state.favoriteOrder = songs;
        }
        render();
      });
    }
    if (showLibrary && artistList && state.initialArtistScrollPending && scroller.clientHeight) {
      artistList.centerCurrent();
      state.initialArtistScrollPending = false;
    }
    if (showLibrary) artistList?.renderRange();
    if (view.dataset.screen === 'artist' && state.previewState === 'ready' && scroller.clientHeight &&
        state.truncationExample !== 'example:artist-genres') {
      const { route, albumScrollPositions } = state;
      if (!albumScrollPositions.has(route)) {
        centerRow(scroller, view.querySelector('.album-link.current'));
      }
      albumScrollPositions.set(route, scroller.scrollTop);
      scroller.addEventListener('scroll', () => albumScrollPositions.set(route, scroller.scrollTop), { passive: true });
    }
    if (scroller.matches('.queue-list')) {
      const currentRow = scroller.querySelector('.track-row.current');
      if (centerCurrentSong) centerRow(scroller, currentRow);
      const update = () => updateCurrentSongButton(view, scroller, currentRow);
      scroller.addEventListener('scroll', update, { passive: true });
      update();
    }
    if (scrollToSimilarArtists) {
      const heading = view.querySelector('.similar-artists-grid')?.previousElementSibling;
      if (heading) {
        scroller.scrollTop += heading.getBoundingClientRect().top - view.querySelector('.topbar').getBoundingClientRect().bottom - 24;
      }
    }
    state.scroll = scroller.scrollTop;
    showNotifications();
    syncOffcanvas();
    if (state.route === 'search' && (screenChanged || focusAction === 'tab:search') && !base.inert) {
      view.querySelector('[data-field="query"]').focus({ preventScroll: true });
    } else if (!state.sheet && focusAction) {
      if (isOpen(sheet)) sheetFocus = focusAction;
      else focusControl(surface, focusAction);
    }
  }

  panel.addEventListener('click', event => {
    const clearSearch = event.target.closest('.artist-filter-clear');
    if (clearSearch) {
      const picker = clearSearch.closest('.artist-filter-picker');
      const input = picker.querySelector('[data-field="filter-search"]');
      input.value = '';
      updateArtistFilterResults(input);
      input.focus({ preventScroll: true });
      return;
    }
    const target = event.target.closest('[data-action]');
    if (!target || target.closest('.offcanvas.showing, .offcanvas.hiding')) return;
    const action = target.dataset.action;
    if (action === 'close-now') return playerOffcanvas.hide();
    if (action === 'dismiss') return sheetOffcanvas.hide();
    if (state.sheet === 'artist-filter-picker' && (action.startsWith('artist-filter:') || action === 'reset-artist-filter')) {
      return closeArtistFilterPicker(action);
    }
    if (action === 'show-current-song') {
      const scroller = scrollContainer();
      if (scroller.classList.contains('scroll-paused')) return;
      scroller.classList.add('scroll-paused');
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!scroller.isConnected) return;
        scroller.classList.remove('scroll-paused');
        const row = scroller.querySelector('.track-row.current');
        centerRow(scroller, row);
        updateCurrentSongButton(scroller.parentElement, scroller, row);
        state.scroll = scroller.scrollTop;
      }));
      return;
    }
    if (action === 'copy-key') {
      const copyState = state;
      navigator.clipboard.writeText('pony-demo-key').then(
        () => notify(copyState, 'Generate API Key', 'OpenSubsonic API key has been copied to the clipboard.'),
        () => notify(copyState, 'Generate API Key', 'OpenSubsonic API key could not be copied to clipboard.', 'error'),
      ).then(() => {
        if (copyState === state) showNotifications();
      });
      return;
    }
    const startRoute = state.route;
    state.scroll = scrollContainer().scrollTop;
    if (action.startsWith('sheet:') && !state.sheet) state.sheetOrigin = action;
    applyAction(state, action, startJob);
    const openingQueue = state.route === 'queue' && (startRoute !== state.route || action === 'tab:queue');
    const focusAction = state.sheetOrigin || (action === 'clear-artist-sort' ? 'sheet:filters' : action);
    render(startRoute === state.route ? focusAction : '', openingQueue);
    if (action.startsWith('go-song:')) activeSurface().querySelector('.track-row.selected')?.scrollIntoView({ block: 'nearest' });
    if (!state.sheet) state.sheetOrigin = '';
  });

  panel.addEventListener('input', event => {
    if (event.target.name === 'host') event.target.setCustomValidity('');
    if (event.target.dataset.field === 'filter-search') updateArtistFilterResults(event.target);
    if (event.target.dataset.field === 'query') {
      state.query = event.target.value;
      panel.querySelector('.search-results').innerHTML = searchResults(state);
    }
    if (event.target.dataset.field === 'seek') {
      state.progress = Number(event.target.value);
      event.target.style.setProperty('--seek-fill', `${progressPercent(state.progress, Number(event.target.max))}%`);
      panel.querySelector('.elapsed').textContent = time(state.progress);
    }
  });

  sheet.addEventListener('keydown', event => {
    if (event.target.dataset.field !== 'filter-search' || event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    event.target.closest('.artist-filter-picker')
      .querySelector('[data-filter-group]:not([hidden]) [data-filter-label]:not([hidden])')?.focus();
  });

  panel.addEventListener('change', event => {
    if (event.target.name === 'protocol') {
      const port = event.target.form.elements.port;
      const https = event.target.value === 'HTTPS';
      if (!port.value || port.value === (https ? '80' : '443')) port.value = https ? '443' : '80';
    }
    if (state.sheet === 'filters' && event.target.name === 'order') state.artistSortDraft = event.target.value;
    if (event.target.dataset.field === 'log-level') {
      state.logLevel = event.target.value;
      const rows = panel.querySelector('.system-log tbody');
      if (rows) rows.innerHTML = systemLogRows(state.logLevel);
    }
    if (event.target.name === 'taskResult' || event.target.name === 'taskType') {
      state[event.target.name] = event.target.value;
      const rows = panel.querySelector('.discovery-tasks tbody');
      if (rows) rows.innerHTML = discoveryTaskRows(state);
    }
  });

  panel.addEventListener('submit', event => {
    if (!event.target.dataset.form) return;
    event.preventDefault();
    if (state.previewState === 'loading') return;
    if (event.target.dataset.form === 'server') {
      verifyServer(event.target);
      return;
    }
    state.scroll = scrollContainer().scrollTop;
    if (applyForm(state, event.target, startJob) === false) return;
    render(state.sheetOrigin);
    state.sheetOrigin = '';
  });

  function updateVerification(form) {
    const checking = form.dataset.checking === 'true' || state.previewState === 'loading';
    const failed = !checking && (form.dataset.failed === 'true' || state.previewState === 'error');
    let message = '';
    if (failed) message = simulatedFailures.has('server-uninstalled')
      ? 'Pony is reachable but has not been installed.'
      : 'Could not connect to this Pony server.';
    form.elements.connection.disabled = checking;
    form.elements.verification.value = message;
    form.elements.verification.classList.toggle('text-danger', failed);
  }

  function verifyServer(form) {
    const { protocol, host, port } = form.elements;
    const name = host.value.trim();
    const address = name.includes(':') && !name.startsWith('[') ? `[${name}]` : name;
    let hostname;
    try {
      if (!name || /[\s/@?#\\]/.test(name)) throw new Error();
      hostname = new URL(`${protocol.value.toLowerCase()}://${address}:${port.value}`).hostname;
    } catch {
      host.setCustomValidity('Enter a hostname or IP address without a protocol, path or port.');
      host.reportValidity();
      return;
    }
    const connection = { protocol: protocol.value, host: hostname, port: port.value };
    form.dataset.checking = 'true';
    updateVerification(form);
    setTimeout(() => {
      if (!form.isConnected) return;
      delete form.dataset.checking;
      if (state.previewState !== 'ready' || simulatedFailures.has('server-uninstalled')) {
        form.dataset.failed = 'true';
        updateVerification(form);
        return;
      }
      state.server = connection;
      try { localStorage.setItem(mockServerKey, JSON.stringify(connection)); } catch {}
      go(state, 'login', true);
      render();
    }, 350);
  }

  player.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const controls = [...player.querySelectorAll(':is(button,input):not(:disabled)')];
    const edge = event.shiftKey ? controls[0] : controls.at(-1);
    if (document.activeElement === edge) {
      event.preventDefault();
      (event.shiftKey ? controls.at(-1) : controls[0]).focus();
    }
  });

  function openPreview(screen, example = '') {
    const { theme, previewState } = state;
    const exampleQueue = example === 'example:queue-summary' ? seededTracks.slice(0, 23) : undefined;
    const nextState = example ? demoState(theme, exampleQueue) : regularState;
    if (nextState !== state) notifications.replaceChildren();
    state = nextState;
    state.theme = theme;
    state.previewState = previewState;
    state.truncationExample = example;

    const library = screen === 'library' || screen.startsWith('library:');
    const route = library ? 'library' : screen;
    if (androidPreview && route === 'login') {
      state.server ??= { protocol: 'HTTPS', host: 'pony.example.org', port: '443' };
    }
    if (route === 'search' && !state.query) state.query = artists[firstArtistWithAlbums].name;
    if (library) state.libraryTab = screen.split(':')[1] ?? 'artists';
    if (example === 'example:artist-filter') state.artistFilter = `genre:${exampleGenre}`;
    go(state, route, true);
    render('', route === 'queue', example === 'example:similar-artists');
  }

  return { get state() { return state; }, openPreview, render };
}

const phones = [createPhone(document.getElementById('dark-phone'), demoState(phoneLayout.matches ? preferredTheme() : 'dark')), createPhone(document.getElementById('light-phone'), demoState('light'))];
phoneLayout.addEventListener('change', event => {
  phones[0].state.theme = event.matches ? preferredTheme() : 'dark';
  phones[0].render();
});

const reviewTabs = document.getElementById('review-tabs');
const screenOptions = screens => screens.map(([route, label]) => `<option value="${route}">${label}</option>`).join('');
reviewTabs.innerHTML = `${demoScreens.map(([route, label]) => `<button type="button" data-review="${route}" aria-pressed="false">${label}</button>`).join('')}
  <select id="review-screen" aria-label="Additional screens"><option value="">More screens</option><optgroup label="Truncation examples">${screenOptions(truncationExamples)}</optgroup>${screenOptions(moreScreens)}</select>
  <label class="review-state">State <select id="review-state"><option value="ready">Ready</option><option value="loading">Loading</option><option value="error">Error</option></select></label>`;
const reviewScreen = document.getElementById('review-screen');
const reviewState = document.getElementById('review-state');
reviewState.value = previewState;

function showBoth(example) {
  const truncationExample = truncationExamples.find(([screen]) => screen === example);
  const screen = truncationExample?.[2] ?? example;
  for (const button of reviewTabs.querySelectorAll('[data-review]')) button.setAttribute('aria-pressed', String(button.dataset.review === example));
  reviewScreen.value = truncationExample || moreScreens.some(([screen]) => screen === example) ? example : '';
  for (const phone of phones) phone.openPreview(screen, truncationExample?.[0]);
}

reviewTabs.addEventListener('click', event => {
  const tab = event.target.closest('[data-review]');
  if (tab) showBoth(tab.dataset.review);
});
reviewScreen.addEventListener('change', () => { if (reviewScreen.value) showBoth(reviewScreen.value); });
reviewState.addEventListener('change', () => {
  for (const { state, render } of phones) {
    state.previewState = reviewState.value;
    state.scroll = 0;
    render();
  }
});

const requestedScreen = previewParams.get('screen');
const previewScreen = androidPreview && requestedScreen === 'login:server-button' ? 'login' : requestedScreen;
if ([...demoScreens, ...moreScreens, ...truncationExamples].some(([screen]) => screen === previewScreen)) {
  showBoth(previewScreen);
} else {
  const firstScreen = androidPreview ? (phones[0].state.server ? 'login' : 'server') : 'library';
  showBoth(['loading', 'error', 'partial'].includes(historyStatus) ? 'library:history' : firstScreen);
}
