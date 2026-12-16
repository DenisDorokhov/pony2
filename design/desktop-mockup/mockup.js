'use strict';

const { artists, albums, tracks } = catalog;
const assets = '../mobile-mockup/';
const params = new URLSearchParams(location.search);
const adminConfig = {
  name: 'Demo User', email: 'demo@example.invalid', folders: ['/music'],
  discovery: true, discoveryRunning: false, scanning: false,
};
const byAlbum = albums.map(() => []);
for (const track of tracks) byAlbum[track.album].push(track.id);
for (const songs of byAlbum) {
  songs.sort((a, b) => (tracks[a].disc || 1) - (tracks[b].disc || 1) ||
    (tracks[a].track ?? 0) - (tracks[b].track ?? 0) || tracks[a].title.localeCompare(tracks[b].title));
}

const albumName = id => albums[id].name || 'Unknown Album';
const time = seconds => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
const count = (n, noun) => n.toLocaleString('en') + ' ' + noun + (n === 1 ? '' : 's');
const detail = (...parts) => parts.filter(Boolean).join(' · ');
function summary(ids) {
  const minutes = Math.round(ids.reduce((s, id) => s + tracks[id].duration, 0) / 60);
  const hours = Math.floor(minutes / 60);
  const length = [hours && hours + ' hr', minutes % 60 && minutes % 60 + ' min'].filter(Boolean).join(' ');
  return detail(count(ids.length, 'song'), length);
}

function el(tag, className, ...children) {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children.filter(child => child != null));
  return node;
}

const div = (name, ...children) => el('div', name, ...children);
const icon = name => el('i', 'icon bi-' + name);
const label = (title, subtitle) => el('span', 'label', el('strong', '', title), subtitle && el('small', '', subtitle));

function picture(file, className = '') {
  const image = el('img', className);
  image.alt = '';
  if (!file) image.classList.add('placeholder');
  image.src = assets + (file || 'artwork-placeholder.png');
  return image;
}

function button(name, title, action, ...children) {
  const node = el('button', name, ...children);
  node.type = 'button';
  node.title = title;
  node.onclick = action;
  return node;
}

const tool = (glyph, title, action, state = '') => button('tool ' + state, title, action, icon(glyph));
const action = (glyph, title, run, variant = '') => button('action ' + variant, title, run, icon(glyph), title);

function choose(title, options, value, select) {
  const control = el('select', '');
  control.title = title;
  for (const [key, text] of options) control.add(new Option(text, key));
  control.value = value;
  control.onchange = () => select(control.value);
  return el('label', 'choice', control, icon('chevron-down'));
}

const sample = artists.map(a => byAlbum[a.albums[0]][0]);
const favorites = { name: 'Favorites', ids: [14, 17, 19, ...sample.slice(0, 5)] };
const playlists = [favorites, { name: 'Evening Mix', ids: sample.slice(0, 8) }, { name: 'Focus', ids: sample.slice(8, 15) }];
const historyList = { name: 'History', ids: sample.slice(0, 14) };
const queue = { name: 'Playback Queue', ids: [...byAlbum[2]] };
let position = 1;
let elapsed = 103;
let playing = true;
let repeat = 0;
let volume = 68;
let muted = false;
let artistId = 0;
let albumId = 2;
let collection = null;
let tab = 'Artists';
let filter = '';
let artistSort = 'name';
let albumSort = 'newest';
let previewState = params.get('state') || 'ready';
const current = () => queue.ids[position];

const logo = picture('logo-dark.svg', 'logo');
const theme = tool('sun', '', toggleTheme);
function toggleTheme() {
  setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
}

function setTheme(name) {
  document.documentElement.dataset.theme = name;
  theme.replaceChildren(icon(name === 'dark' ? 'sun' : 'moon-stars'));
  theme.title = name === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  logo.src = assets + 'logo-' + name + '.svg';
}
setTheme(params.get('theme') === 'light' ? 'light' : 'dark');

const search = el('input', '');
search.type = 'search';
search.placeholder = 'Search library';
search.oninput = () => renderSidebar(true);
const tabs = el('nav', 'tabs');
const filters = div('filters');
const library = div('library');
const scanButton = tool('arrow-clockwise', 'Re-scan library', () => showScanning(true));
const sidebar = el('aside', 'sidebar',
  div('brand', logo, scanButton, theme, tool('gear-fill', 'Settings', showSettingsMenu)),
  el('label', 'search', icon('search'), search), tabs, filters, library,
  div('stats', detail(count(artists.length, 'artist'), count(albums.length, 'album'), count(tracks.length, 'song'))));
const content = el('main', 'content');
const deck = el('footer', 'deck');
const dialog = el('dialog', '');
const menu = div('menu');
menu.popover = 'auto';
document.body.append(sidebar, content, deck, dialog, menu);

function openDialog(title, body, variant = '', back = null) {
  menu.hidePopover();
  dialog.className = variant;
  const header = div('dialog-header', back ? tool('chevron-left', 'Back', back) : null,
    el('h2', '', title), tool('x-lg', 'Close', () => dialog.close()));
  dialog.replaceChildren(header, body);
  if (!dialog.open) dialog.showModal();
}
dialog.onclick = event => {
  if (event.target === dialog) dialog.close();
};

function adminDialog(title, body, back = null, variant = '') {
  openDialog(title, div('admin-body', body), 'admin-dialog ' + variant, back);
}

function updateScanButton() {
  const busy = adminConfig.scanning || adminConfig.discoveryRunning;
  scanButton.classList.toggle('busy', busy);
  scanButton.title = adminConfig.scanning ? 'Scanning' : adminConfig.discoveryRunning ? 'Discovery' : 'Re-scan library';
  scanButton.onclick = () => adminConfig.discoveryRunning ? showDiscovery() : showScanning(!adminConfig.scanning);
}

function showSettingsMenu(event) {
  const items = [
    ['person-lines-fill', 'Profile', showProfile],
    ['binoculars-fill', 'Scanning', () => showScanning()],
    ...(adminConfig.discovery ? [['stars', 'Discovery', () => showDiscovery()]] : []),
    ['receipt-cutoff', 'Log', showLog],
    ['people-fill', 'Users', showUsers],
    ['sliders', 'System Settings', () => showSystemSettings()],
    ['image', 'Preview screens', showPreview],
  ];
  showMenu(event, items);
}

function showPreview() {
  let screen = 'library';
  let stateName = previewState;
  const state = choose('Preview state', [['ready', 'Ready'], ['loading', 'Loading'], ['error', 'Error']], previewState, value => {
    stateName = value;
  });
  openDialog('Preview screens', div('settings',
    div('setting', 'Screen', choose('Screen', Object.entries(previews).map(([key, item]) => [key, item[0]]), screen, value => { screen = value; })),
    div('setting', 'Appearance', choose('Appearance', [['dark', 'Dark'], ['light', 'Light']], document.documentElement.dataset.theme, setTheme)),
    div('setting', 'Preview state', state), button('action primary', 'Open preview', () => {
      dialog.close();
      previewState = stateName;
      selectTab('Artists');
      previews[screen][1]();
    }, 'Open preview')));
}

function selectTab(name) {
  tab = name;
  search.value = '';
  if (tab === 'Artists') collection = null;
  if (tab === 'Playlists') collection = favorites;
  if (tab === 'History') collection = historyList;
  selectedSong = null;
  content.scrollTop = 0;
  render(true);
}

const artistIds = artists.map((_, id) => id);
function artistFilterOptions() {
  const options = [['', 'All artists'], ['recent', 'Recently updated']];
  for (const genre of [...new Set(artists.flatMap(a => a.genres))].sort()) options.push(['genre:' + genre, genre]);
  for (const country of [...new Set(artists.map(a => a.country).filter(Boolean))].sort()) options.push(['country:' + country, country]);
  return options;
}

function artistRow(id) {
  const artist = artists[id];
  const selected = !collection && id === artistId;
  return button('entry' + (selected ? ' selected' : ''), artist.name, () => showArtist(id),
    picture(artist.avatar || artist.artwork, 'avatar'), label(artist.name, detail(artist.genres.join(', '), artist.country)),
    tracks[current()]?.artist === id ? icon(playing ? 'volume-up-fill' : 'volume-off-fill') : null);
}

function showArtist(id, album, song) {
  dialog.close();
  const active = tracks[current()];
  if (artistId !== id || album != null) {
    albumId = album ?? (active?.artist === id ? active.album : artists[id].albums[0]);
  }
  if (filter && !filteredArtists().includes(id)) filter = '';
  artistId = id;
  selectTab('Artists');
  if (album == null && active?.artist === id) {
    album = active.album;
    song = active.id;
  }
  if (album != null) albumRows.get(album)?.scrollIntoView({ block: 'start' });
  const row = songRows.get(song);
  if (row) {
    row.scrollIntoView({ block: 'nearest' });
    selectSong(song);
  }
}

function filteredArtists() {
  const ids = artistIds.filter(id => !filter || filter === 'recent' ||
    filter === 'country:' + artists[id].country || artists[id].genres.some(genre => filter === 'genre:' + genre));
  const name = id => artists[id].name.replace(/^The /i, '');
  if (filter === 'recent' || artistSort === 'recent') ids.sort((a, b) => artists[b].modified.localeCompare(artists[a].modified));
  else ids.sort((a, b) => name(a).localeCompare(name(b), 'en'));
  if (filter === 'recent') return ids.slice(0, 10);
  return artistSort === 'reverse' ? ids.reverse() : ids;
}

function renderSidebar(reset = false) {
  tabs.replaceChildren(...['Artists', 'Playlists', 'History'].map(name =>
    button(tab === name ? 'active' : '', name, () => selectTab(name), name)));
  const query = search.value.trim().toLowerCase();
  const top = reset ? 0 : library.scrollTop;
  filters.replaceChildren();
  library.replaceChildren();
  let selected;
  if (query) {
    const matches = text => text.toLowerCase().includes(query);
    function group(name, rows) {
      if (rows.length) library.append(el('h3', '', name), ...rows);
    }
    group('Artists', artistIds.filter(id => matches(artists[id].name)).slice(0, 20).map(artistRow));
    group('Albums', albums.map((_, id) => id).filter(id => matches(albumName(id))).slice(0, 20).map(id =>
      button('entry', albumName(id), () => showArtist(albums[id].artist, id), picture(albums[id].artwork), label(albumName(id), artists[albums[id].artist].name))));
    group('Songs', tracks.filter(song => matches(song.title)).slice(0, 20).map(song =>
      button('entry', song.title, () => showArtist(song.artist, song.album, song.id),
        picture(albums[song.album].artwork), label(song.title, artists[song.artist].name))));
    if (!library.childElementCount) library.append(div('empty', 'No results found'));
  } else if (tab === 'Artists') {
    const options = artistFilterOptions();
    if (!options.some(([value]) => value === filter)) filter = '';
    filters.append(choose('Filter artists', options, filter, value => {
      filter = value;
      renderSidebar(true);
    }));
    if (filter !== 'recent') filters.append(choose('Sort artists', [['name', 'A–Z'], ['reverse', 'Z–A'], ['recent', 'Recent']], artistSort, value => {
      artistSort = value;
      renderSidebar(true);
    }));
    for (const id of filteredArtists()) {
      const row = artistRow(id);
      if (artistId === id) selected = row;
      library.append(row);
    }
  } else if (tab === 'Playlists') {
    filters.append(action('plus-lg', 'New playlist', () => createPlaylist()));
    for (const list of playlists) {
      library.append(button('entry' + (list === collection ? ' selected' : ''), list.name, () => {
        collection = list;
        content.scrollTop = 0;
        render();
      }, list === favorites ? icon('star-fill') : icon('music-note-list'), label(list.name, count(list.ids.length, 'song'))));
    }
  } else {
    filters.append('Recently played');
    for (const id of historyList.ids) {
      const song = tracks[id];
      library.append(button('entry', song.title, () => showArtist(song.artist, song.album, id),
        picture(albums[song.album].artwork), label(song.title, artists[song.artist].name)));
    }
  }
  library.scrollTop = top;
  if (reset && selected) selected.scrollIntoView({ block: 'center' });
}

function createPlaylist(song) {
  const title = el('input', '');
  title.placeholder = 'Playlist name';
  title.required = true;
  title.maxLength = 100;
  const form = el('form', 'settings', title, el('button', 'action primary', 'Create'));
  form.onsubmit = event => {
    event.preventDefault();
    if (!title.value.trim()) return;
    const list = { name: title.value.trim(), ids: song == null ? [] : [song] };
    playlists.push(list);
    dialog.close();
    if (song == null) {
      collection = list;
      content.scrollTop = 0;
    }
    render();
  };
  openDialog('New playlist', form);
}

function showBiography() {
  const artist = artists[artistId];
  const body = div('bio');
  if (artist.biographyArtwork) body.append(picture(artist.biographyArtwork));
  for (const paragraph of artist.biographyParagraphs) body.append(el('p', '', paragraph.map(part => part.text).join('')));
  if (artist.similarArtists?.length) body.append(el('h2', '', 'Similar artists'), ...artist.similarArtists.map(artistRow));
  openDialog(artist.name, body);
}

function showArtwork(id) {
  openDialog(albumName(id), picture(albums[id].artwork, 'artwork'), 'art-dialog');
}

function showMenu(event, items) {
  menu.replaceChildren(...items.map(([glyph, title, run]) => action(glyph, title, () => {
    menu.hidePopover();
    run();
  })));
  const box = event.currentTarget.getBoundingClientRect();
  menu.showPopover();
  menu.style.left = Math.max(8, box.right - menu.offsetWidth) + 'px';
  menu.style.top = (box.bottom + menu.offsetHeight + 10 <= innerHeight ? box.bottom + 5 :
    Math.max(8, box.top - menu.offsetHeight - 5)) + 'px';
}

function trackActions(event, ids, album = null) {
  const items = [
    ['play-circle-fill', 'Play next', () => enqueue(ids, position + 1)],
    ['plus-circle', 'Add to queue', () => enqueue(ids, queue.ids.length)],
  ];
  if (album != null) {
    items.unshift(['play-fill', 'Play album', () => play(ids)]);
    if (adminConfig.discovery) items.push(
      ['stars', 'Discovery tasks', () => showDiscoveryTasks({ album })],
      ['pencil', 'Edit album', () => showAlbumEdit(album)]);
  } else if (ids.length === 1) {
    const song = tracks[ids[0]];
    items.push(['disc', 'Show in album', () => showArtist(song.artist, song.album, song.id)]);
    for (const list of playlists.slice(1)) {
      if (!list.ids.includes(song.id)) items.push(['music-note-list', 'Add to ' + list.name, () => {
        list.ids.push(song.id);
        render();
      }]);
    }
    items.push(['plus-lg', 'New playlist', () => createPlaylist(song.id)]);
    if (playlists.includes(collection) && collection !== favorites) items.push(['trash', 'Remove from playlist', () => {
      collection.ids.splice(collection.ids.indexOf(song.id), 1);
      render();
    }]);
  }
  showMenu(event, items);
}

function enqueue(ids, at) {
  queue.ids.splice(at, 0, ...ids);
  if (position === -1) {
    position = 0;
    elapsed = 0;
    render();
  }
  showQueue();
}

function favorite(id) {
  const liked = favorites.ids.includes(id);
  return tool(liked ? 'star-fill' : 'star', liked ? 'Remove from favorites' : 'Add to favorites', () => {
    if (liked) favorites.ids.splice(favorites.ids.indexOf(id), 1);
    else favorites.ids.unshift(id);
    render();
  }, liked ? 'liked' : '');
}

const songRows = new Map();
let activeQueueRow;
function songList(list) {
  const inQueue = list === queue;
  if (inQueue) activeQueueRow = null;
  const rows = div('songs');
  if (!list.ids.length) rows.append(div('empty', inQueue ? 'Your playback queue is empty' : 'No songs yet'));
  list.ids.forEach((id, index) => {
    const song = tracks[id];
    const active = inQueue ? index === position : id === current();
    const marker = active ? icon(playing ? 'volume-up-fill' : 'volume-off-fill') : String(index + 1);
    const launch = () => {
      if (active) togglePlayback();
      else if (inQueue) start(index);
      else play(list.ids, index);
    };
    const number = el('span', 'number', el('span', '', marker), icon(active && playing ? 'pause-fill' : 'play-fill'));
    const title = label(song.title, artists[song.artist].name);
    let more;
    if (inQueue) more = tool('x-lg', 'Remove from queue', () => removeQueued(index));
    else if (list === highlights) more = tool('disc', 'Show in album', () => showArtist(song.artist, song.album, id));
    else more = tool('three-dots', 'Actions for ' + song.title, event => trackActions(event, [id]));
    const row = div('song' + (active ? ' current' : ''),
      button('song-main', song.title, launch, number, picture(albums[song.album].artwork), title,
        song.topTrack ? icon('fire') : null),
      favorite(id), el('time', '', time(song.duration)), more);
    if (inQueue && active) activeQueueRow = row;
    rows.append(row);
  });
  return rows;
}

function trackSection(list) {
  const header = div('section-heading', div('info', el('h2', '', list.name), el('small', '', summary(list.ids))));
  if (list.ids.length) header.append(
    tool('play-fill', 'Play all', () => play(list.ids), 'round'),
    tool('three-dots', 'More actions', event => trackActions(event, list.ids)));
  return el('section', 'track-section', header, songList(list));
}

const highlights = { ids: [] };
function showHighlights() {
  const liked = highlights.ids.filter(id => favorites.ids.includes(id)).length;
  const stats = detail(count(liked, 'favorite'), count(highlights.ids.length - liked, 'top track'));
  const rows = songList(highlights);
  const position = queueRows?.scrollTop || 0;
  queueRows = rows;
  openDialog(artists[artistId].name, div('queue', el('small', '', stats), rows), 'highlights-dialog');
  rows.scrollTop = position;
}

function artistHeader(artist, ids) {
  const banner = el('header', 'artist-header');
  const file = artist.biographyArtwork || artist.avatar || artist.artwork;
  if (file) {
    const photo = picture(file, 'banner-photo');
    const faces = artist.biographyArtwork && artist.biographyFaces;
    if (faces?.length) {
      const top = Math.min(...faces.map(f => f.yMin));
      const bottom = Math.max(...faces.map(f => f.yMax));
      photo.style.setProperty('--focus', (top + bottom) * 50 + '%');
      photo.onload = () => {
        const ratio = photo.naturalWidth / photo.naturalHeight;
        photo.style.setProperty('--crop-width', 70 * ratio / (bottom - top) + 'cqh');
      };
    }
    banner.append(div('photo-frame', photo));
  }
  const actions = div('actions',
    action('play-fill', 'Play', () => play(ids), 'primary'),
    action('shuffle', 'Shuffle', () => play(shuffled(ids)), 'compact'));
  if (adminConfig.discovery && artist.biographyParagraphs.length) actions.append(action('book', 'About', showBiography, 'compact'));
  const likes = favorites.ids.filter(id => tracks[id].artist === artistId);
  highlights.ids = [...new Set([...likes, ...ids.filter(id => tracks[id].topTrack)])];
  if (highlights.ids.length) actions.append(button('action highlights', 'Favorites and top tracks', showHighlights,
    icon(likes.length ? 'star-fill' : 'fire'), String(highlights.ids.length)));
  actions.append(tool('three-dots-vertical', 'Artist actions', event => {
    const items = [
      ['play-circle-fill', 'Play next', () => enqueue(ids, position + 1)],
      ['plus-circle', 'Add to queue', () => enqueue(ids, queue.ids.length)],
    ];
    if (adminConfig.discovery) items.push(
      ['stars', 'Discovery tasks', () => showDiscoveryTasks({ artist: artistId })],
      ['pencil', 'Edit artist', () => showArtistEdit(artistId)]);
    showMenu(event, items);
  }));
  const order = choose('Sort albums', [
    ['newest', 'Newest first'], ['oldest', 'Oldest first'], ['name', 'Name A–Z'],
    ['reverse', 'Name Z–A'], ['recent', 'Recently modified'], ['earliest', 'Earliest modified'],
  ], albumSort, value => {
    albumSort = value;
    renderContent();
  });
  actions.append(order);
  banner.append(div('artist-info', el('h1', '', artist.name),
    el('p', '', detail(artist.genres.join(', '), artist.country, count(artist.albums.length, 'album'), count(ids.length, 'song'))), actions));
  return banner;
}

function sortedAlbums(artist) {
  const ids = [...artist.albums];
  ids.sort((a, b) => {
    const byName = albumName(a).localeCompare(albumName(b), 'en');
    if (albumSort === 'name' || albumSort === 'reverse') return byName;
    if (albumSort === 'recent' || albumSort === 'earliest') return albums[a].modified.localeCompare(albums[b].modified) || byName;
    return (albums[a].year || 0) - (albums[b].year || 0) || byName;
  });
  return ['newest', 'reverse', 'recent'].includes(albumSort) ? ids.reverse() : ids;
}

const albumList = div('albums');
const albumRows = new Map();
albumList.onscroll = () => menu.hidePopover();
let selectedSong;
function selectSong(id) {
  songRows.get(selectedSong)?.classList.remove('selected');
  selectedSong = id;
  songRows.get(id)?.classList.add('selected');
}

function albumSong(id, artistSongs) {
  const song = tracks[id];
  const active = id === current();
  const pause = active && playing;
  const launch = () => play(artistSongs, artistSongs.indexOf(id));
  const number = button('number', pause ? 'Pause' : 'Play', active ? togglePlayback : launch,
    el('span', '', active ? icon(playing ? 'volume-up-fill' : 'volume-off-fill') : song.track),
    icon(pause ? 'pause-fill' : 'play-fill'));
  const title = button('song-main', song.title, null, el('strong', '', song.title));
  title.ondblclick = event => {
    if (!event.altKey) launch();
  };
  const row = div('song', number, title,
    song.topTrack && !favorites.ids.includes(id) ? icon('fire') : null, favorite(id),
    el('time', '', time(song.duration)),
    tool('three-dots-vertical', 'Actions for ' + song.title, event => trackActions(event, [id]), 'song-menu'));
  row.onmousedown = event => {
    if (event.button === 0 && !event.altKey) selectSong(id);
  };
  if (active) row.classList.add('current');
  if (selectedSong === id) row.classList.add('selected');
  songRows.set(id, row);
  return row;
}

function albumSection(id, artistSongs) {
  const album = albums[id];
  const songs = byAlbum[id];
  const title = albumName(id) + (album.year ? ' [' + album.year + ']' : '') + '\n' + summary(songs);
  const cover = button('album-cover', title, () => showArtwork(id), picture(album.artwork));
  cover.disabled = !album.artwork;
  const heading = el('h2', 'album-heading', el('span', 'album-name', albumName(id)));
  heading.title = title;
  if (album.year) heading.append(el('small', '', album.year));
  if (album.releaseType) heading.append(el('span', 'badge ' + album.releaseType,
    album.releaseType === 'Compilation' ? 'COMP' : album.releaseType.toUpperCase()));
  heading.append(tool('three-dots-vertical', 'Album actions', event => {
    albumId = id;
    trackActions(event, songs, id);
  }));
  const body = div('album-body', heading);
  const discs = new Map();
  for (const song of songs) {
    const disc = tracks[song].disc || 1;
    if (!discs.has(disc)) discs.set(disc, div('album-songs'));
    discs.get(disc).append(albumSong(song, artistSongs));
  }
  for (const [disc, rows] of discs) {
    if (discs.size > 1 || disc !== 1) body.append(el('h3', 'disc', 'Disc ' + disc));
    body.append(rows);
  }
  const section = el('section', 'album', cover, body);
  albumRows.set(id, section);
  return section;
}

function renderContent(keepPosition = false) {
  const y = content.scrollTop;
  const offset = keepPosition ? albumList.scrollTop : 0;
  albumRows.clear();
  songRows.clear();
  if (previewState === 'error' || previewState === 'loading') {
    const failed = previewState === 'error';
    const text = failed ? 'Retry' : 'Show library';
    content.replaceChildren(div('status', icon(failed ? 'exclamation-triangle-fill' : 'arrow-clockwise'),
      failed ? 'Could not load library' : 'Loading library…',
      button('action', text, () => { previewState = 'ready'; render(); }, text)));
  } else if (collection) {
    content.replaceChildren(trackSection(collection));
  } else {
    const artist = artists[artistId];
    const ids = sortedAlbums(artist);
    const artistSongs = ids.flatMap(id => byAlbum[id]);
    albumList.replaceChildren(...ids.map(id => albumSection(id, artistSongs)));
    content.replaceChildren(artistHeader(artist, artistSongs), albumList);
    albumList.scrollTop = offset;
  }
  content.scrollTop = y;
}

function shuffled(ids) {
  const songs = [...ids];
  for (let i = songs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [songs[i], songs[j]] = [songs[j], songs[i]];
  }
  return songs;
}

function play(ids, index = 0) {
  queue.ids = [...ids];
  start(index);
}

function start(index) {
  position = index;
  playing = true;
  elapsed = 0;
  historyList.ids = [current(), ...historyList.ids.filter(id => id !== current())];
  render();
}

function togglePlayback() {
  if (current() == null) return play(byAlbum[albumId]);
  if (elapsed === tracks[current()].duration) elapsed = 0;
  playing = !playing;
  render();
}

function advance(step) {
  const next = position + step;
  if (queue.ids[next] != null) start(next);
  else if (repeat === 1) start(step > 0 ? 0 : queue.ids.length - 1);
  else if (step < 0) {
    elapsed = 0;
    renderDeck();
  }
  else {
    playing = false;
    render();
  }
}

function removeQueued(index) {
  queue.ids.splice(index, 1);
  if (index < position) position--;
  else if (index === position) {
    position = Math.min(index, queue.ids.length - 1);
    elapsed = 0;
    if (position === -1) playing = false;
  }
  render();
}

function showQueue() {
  const rows = songList(queue);
  const y = queueRows?.scrollTop;
  queueRows = rows;
  openDialog(queue.name, div('queue', el('small', '', summary(queue.ids)), rows), 'queue-dialog');
  if (y != null) rows.scrollTop = y;
  else activeQueueRow?.scrollIntoView({ block: 'center' });
}
let queueRows;
dialog.onclose = () => {
  queueRows = null;
  renderDeck();
};

function slider(title, value, max, update) {
  const input = el('input', 'slider');
  input.type = 'range';
  input.title = title;
  input.max = max;
  input.value = value;
  input.oninput = () => {
    input.style.setProperty('--fill', input.valueAsNumber / max * 100 + '%');
    update(input.valueAsNumber);
  };
  input.style.setProperty('--fill', value / max * 100 + '%');
  return input;
}

const controls = div('controls');
let seek;
let clock;
function renderDeck() {
  const song = tracks[current()];
  if (!song) {
    deck.replaceChildren(div('now', 'Nothing playing'), tool('play-fill', 'Play album', togglePlayback, 'play'),
      tool('list-ol', 'Playback queue', showQueue));
    return;
  }
  const now = div('now', button('cover', 'View artwork', () => showArtwork(song.album), picture(albums[song.album].artwork)),
    button('now-text', 'Show in album', () => showArtist(song.artist, song.album, song.id), label(song.title, artists[song.artist].name)),
    favorite(song.id));
  const transport = div('transport',
    tool('shuffle', 'Shuffle remaining songs', () => {
      queue.ids = [...queue.ids.slice(0, position + 1), ...shuffled(queue.ids.slice(position + 1))];
      showQueue();
    }),
    tool('skip-backward-fill', 'Previous', () => advance(-1)),
    tool(playing ? 'pause-fill' : 'play-fill', playing ? 'Pause' : 'Play', togglePlayback, 'play'),
    tool('skip-forward-fill', 'Next', () => advance(1)),
    tool(repeat === 2 ? 'repeat-1' : 'repeat', ['Repeat all', 'Repeat one', 'Repeat off'][repeat], () => {
      repeat = (repeat + 1) % 3;
      renderDeck();
    }, repeat ? 'active' : ''));
  clock = el('time', '', time(elapsed));
  seek = slider('Playback position', elapsed, song.duration, value => {
    elapsed = value;
    clock.textContent = time(value);
  });
  const timeline = div('timeline', clock, seek, el('time', '', time(song.duration)));
  const mute = tool(muted || !volume ? 'volume-mute' : 'volume-up', muted || !volume ? 'Unmute' : 'Mute', () => {
    if (!volume) { volume = 68; muted = false; }
    else muted = !muted;
    renderDeck();
  });
  const level = slider('Volume', muted ? 0 : volume, 100, value => {
    muted = false;
    volume = value;
    mute.title = volume ? 'Mute' : 'Unmute';
    mute.replaceChildren(icon(volume ? 'volume-up' : 'volume-mute'));
  });
  controls.replaceChildren(transport, timeline);
  deck.replaceChildren(now, controls,
    div('tools', mute, level, tool('list-ol', 'Playback queue', showQueue),
      tool('arrows-angle-expand', 'Now playing', showPlayer)));
  if (dialog.open && dialog.classList.contains('player-dialog')) showPlayer();
}

function showPlayer() {
  const song = tracks[current()];
  if (!song) return showQueue();
  const close = tool('chevron-down', 'Minimize', () => dialog.close());
  const cover = picture(albums[song.album].artwork);
  const body = div('full-player', close, cover, label(song.title, detail(artists[song.artist].name, albumName(song.album))),
    div('full-controls', favorite(song.id), controls, tool('list-ol', 'Playback queue', showQueue)));
  if (albums[song.album].artwork) body.style.setProperty('--art', 'url("' + cover.src + '")');
  dialog.className = 'player-dialog';
  dialog.replaceChildren(body);
  if (!dialog.open) dialog.showModal();
}

function render(reset = false) {
  renderSidebar(reset);
  renderContent(!reset);
  renderDeck();
  if (dialog.open && dialog.classList.contains('queue-dialog')) showQueue();
  if (dialog.open && dialog.classList.contains('highlights-dialog')) showHighlights();
}

// The catalog contains metadata and artwork only. Simulate the transport locally.
setInterval(() => {
  if (!playing) return;
  const duration = tracks[current()].duration;
  elapsed = Math.min(elapsed + 1, duration);
  clock.textContent = time(elapsed);
  seek.value = elapsed;
  seek.style.setProperty('--fill', elapsed / duration * 100 + '%');
  if (elapsed >= duration) {
    if (repeat === 2) start(position);
    else advance(1);
  }
}, 1000);

const previews = {
  library: ['Artist albums', () => {}],
  queue: ['Playback queue', showQueue],
  now: ['Now playing', showPlayer],
  bio: ['Biography', showBiography],
  highlights: ['Favorites and top tracks', showHighlights],
  playlists: ['Playlists', () => selectTab('Playlists')],
  history: ['History', () => selectTab('History')],
  search: ['Search', () => { search.value = artists[artistId].name; renderSidebar(true); }],
  profile: ['Profile', showProfile],
  'api-key': ['OpenSubsonic API key', showApiKey],
  settings: ['System settings', showSystemSettings],
  advanced: ['Advanced settings', () => showSystemSettings(true)],
  users: ['Users', showUsers],
  'user-edit': ['Edit user', () => showUserEdit(1)],
  'user-new': ['New user', showUserEdit],
  scanning: ['Scanning', showScanning],
  'scan-job': ['Scan job', showScanJob],
  log: ['Log', showLog],
  'artist-edit': ['Edit artist', () => showArtistEdit(artistId)],
  'album-edit': ['Edit album', () => showAlbumEdit(albumId)],
  discovery: ['Discovery', showDiscovery],
  'discovery-job': ['Discovery job', showDiscoveryJob],
  'discovery-tasks': ['All discovery tasks', showDiscoveryTasks],
  'job-tasks': ['Job tasks', () => showDiscoveryTasks({ job: 0 }, () => showDiscoveryJob())],
  'artist-tasks': ['Artist tasks', () => showDiscoveryTasks({ artist: artistId })],
  'album-tasks': ['Album tasks', () => showDiscoveryTasks({ album: albumId })],
  'discovery-task': ['Discovery task', showDiscoveryTask],
  result: ['Result', () => showDiscoveryTask(0, 'result')],
  'raw-requests': ['Raw requests', () => showDiscoveryTask(0, 'raw-requests')],
  'raw-responses': ['Raw responses', () => showDiscoveryTask(0, 'raw-responses')],
};

render(true);
const screenName = params.get('screen');
if (screenName === 'preview') showPreview();
else if (Object.hasOwn(previews, screenName)) previews[screenName][1]();
