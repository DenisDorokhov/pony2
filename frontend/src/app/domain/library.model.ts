import {
  AlbumDiscoveryDataDto,
  AlbumDto,
  AlbumSongsDto,
  ArtistDto,
  ArtistDiscoveryDataDto,
  ArtistSongsDto,
  ArtistBiographyDto,
  ImageFaceDto,
  GenreDto,
  PlaybackHistoryDto,
  PlaybackHistorySongDto,
  PlaylistDto,
  PlaylistSongDto,
  PlaylistSongsDto,
  SearchResultDto,
  SongDto
} from './library.dto';
import {formatFileSize} from '../utils/format.utils';
import {CountryCode} from './country.model';

const NAME_COLLATOR = new Intl.Collator(undefined, {sensitivity: 'accent'});

export class Song {

  id: string;
  creationDate: Date;
  updateDate: Date | undefined;
  path: string | undefined;
  mimeType: string;
  fileExtension: string;
  size: number;
  duration: number;
  durationInMinutes: string;
  bitRate: number;
  bitRateVariable: boolean;
  discNumber: number | undefined;
  trackNumber: number | undefined;
  name: string | undefined;
  artistName: string | undefined;
  genreName: string | undefined;
  genreId: string;
  album: Album;
  audioUrl: string;
  formattedSize: string;

  constructor(songDto: SongDto, album: Album) {
    this.id = songDto.id;
    this.creationDate = new Date(songDto.creationDate);
    this.updateDate = songDto.updateDate ? new Date(songDto.updateDate) : undefined;
    this.path = songDto.path;
    this.mimeType = songDto.mimeType;
    this.fileExtension = songDto.fileExtension;
    this.size = songDto.size;
    this.duration = songDto.duration;
    this.durationInMinutes = this.formatSecondsInMinutes(this.duration);
    this.bitRate = songDto.bitRate;
    this.bitRateVariable = songDto.bitRateVariable;
    this.discNumber = songDto.discNumber;
    this.trackNumber = songDto.trackNumber;
    this.name = songDto.name;
    this.artistName = songDto.artistName;
    this.genreName = songDto.genreName;
    this.genreId = songDto.genreId;
    this.album = album;
    this.audioUrl = '/api/file/audio/' + this.id;
    this.formattedSize = formatFileSize(songDto.size);
  }

  get displayArtistName(): string | undefined {
    const albumArtistName = this.album.artist.name;
    if (albumArtistName && this.artistName &&
      this.artistName.trim().toLowerCase() === albumArtistName.trim().toLowerCase()) {
      return albumArtistName;
    }
    return this.artistName;
  }

  get isTopTrack(): boolean {
    return this.album.artist.discoveryData?.topSongIds.includes(this.id) ?? false;
  }

  getRelativeDurationInMinutes(progress: number, fractionDigits = 0) {
    return this.formatSecondsInMinutes(this.duration * progress, fractionDigits);
  }

  private formatSecondsInMinutes(time: number, fractionDigits = 0): string {
    const minutes = Math.floor(time / 60);
    const seconds = Math.floor(time - minutes * 60);
    let buf = minutes + ':';
    if (seconds <= 9) {
      buf += '0';
    }
    buf += seconds;
    if (fractionDigits > 0) {
      const fraction = Math.floor((time - Math.floor(time)) * Math.pow(10, fractionDigits));
      buf += '.' + fraction.toString().padStart(fractionDigits, '0');
    }
    return buf;
  }

  static compare(song1: Song, song2: Song): number {
    const normalizedDisc1 = !song1.discNumber || song1.discNumber < 1 ? 1 : song1.discNumber;
    const normalizedDisc2 = !song2.discNumber || song2.discNumber < 1 ? 1 : song2.discNumber;
    if (normalizedDisc1 > normalizedDisc2) {
      return 1;
    }
    if (normalizedDisc1 < normalizedDisc2) {
      return -1;
    }
    if ((song1.trackNumber ?? 0) > (song2.trackNumber ?? 0)) {
      return 1;
    }
    if ((song1.trackNumber ?? 0) < (song2.trackNumber ?? 0)) {
      return -1;
    }
    if ((song1.name ?? '') > (song2.name ?? '')) {
      return 1;
    }
    if ((song1.name ?? '') < (song2.name ?? '')) {
      return -1;
    }
    return 0;
  }

  static equals(song1: Song | undefined, song2: Song | undefined): boolean {
    if (song1 === song2) {
      return true;
    }
    if (!song1 || !song2) {
      return false;
    }
    return song1.id === song2.id;
  }
}

export class Album {

  id: string;
  creationDate: Date;
  updateDate: Date | undefined;
  name: string | undefined;
  year: number | undefined;
  artworkId: string | undefined;
  artist: Artist;
  discoveryData: AlbumDiscoveryData;
  smallArtworkUrl: string | undefined;
  largeArtworkUrl: string | undefined;

  constructor(albumDto: AlbumDto, artist: Artist, discoveryData?: AlbumDiscoveryDataDto) {
    this.id = albumDto.id;
    this.creationDate = new Date(albumDto.creationDate);
    this.updateDate = albumDto.updateDate ? new Date(albumDto.updateDate) : undefined;
    this.name = albumDto.name;
    this.year = albumDto.year;
    this.artworkId = albumDto.artworkId;
    this.smallArtworkUrl = this.artworkId ? '/api/file/artwork/small/' + this.artworkId : undefined;
    this.largeArtworkUrl = this.artworkId ? '/api/file/artwork/large/' + this.artworkId : undefined;
    this.artist = artist;
    this.discoveryData = new AlbumDiscoveryData(discoveryData);
  }

  static compareByName(album1: Album, album2: Album): number {
    return NAME_COLLATOR.compare(album1.name ?? '', album2.name ?? '');
  }

  static compareByYear(album1: Album, album2: Album): number {
    if ((album1.year ?? 0) > (album2.year ?? 0)) {
      return 1;
    }
    if ((album1.year ?? 0) < (album2.year ?? 0)) {
      return -1;
    }
    const releaseDate1 = album1.discoveryData.releaseDate?.getTime() ?? Number.NEGATIVE_INFINITY;
    const releaseDate2 = album2.discoveryData.releaseDate?.getTime() ?? Number.NEGATIVE_INFINITY;
    if (releaseDate1 > releaseDate2) {
      return 1;
    }
    if (releaseDate1 < releaseDate2) {
      return -1;
    }
    return Album.compareByName(album1, album2);
  }

  static compareByModificationDate(album1: Album, album2: Album): number {
    const artistDate1 = album1.updateDate ? album1.updateDate : album1.creationDate;
    const artistDate2 = album2.updateDate ? album2.updateDate : album2.creationDate;
    if (artistDate1 > artistDate2) {
      return 1;
    }
    if (artistDate1 < artistDate2) {
      return -1;
    }
    return Album.compareByName(album1, album2);
  }
}

export class AlbumDiscoveryData {

  releaseType: AlbumDiscoveryDataDto.ReleaseType;
  overrideReleaseType: AlbumDiscoveryDataDto.ReleaseType | null;
  releaseDate: Date | undefined;

  constructor(dto: AlbumDiscoveryDataDto | undefined) {
    this.releaseType = dto?.releaseType ?? AlbumDiscoveryDataDto.ReleaseType.UNKNOWN;
    this.overrideReleaseType = dto?.overrideReleaseType ?? null;
    this.releaseDate = dto?.releaseDate ? new Date(dto.releaseDate) : undefined;
  }

  get effectiveReleaseType(): AlbumDiscoveryDataDto.ReleaseType {
    return this.overrideReleaseType ?? this.releaseType;
  }
}

export class AlbumSongs {

  album: Album;
  songs: Song[];

  constructor(albumSongsDto: AlbumSongsDto, artist: Artist) {
    this.album = new Album(albumSongsDto.album.album, artist, albumSongsDto.album.discoveryData);
    this.songs = albumSongsDto.songs
      .map(songDto => new Song(songDto, this.album));
  }

  static compareByName(albumSongs1: AlbumSongs, albumSongs2: AlbumSongs): number {
    return Album.compareByName(albumSongs1.album, albumSongs2.album);
  }

  static compareByYear(albumSongs1: AlbumSongs, albumSongs2: AlbumSongs): number {
    return Album.compareByYear(albumSongs1.album, albumSongs2.album);
  }

  static compareByModificationDate(albumSongs1: AlbumSongs, albumSongs2: AlbumSongs): number {
    return Album.compareByModificationDate(albumSongs1.album, albumSongs2.album);
  }
}

export class Genre {

  id: string;
  creationDate: Date;
  updateDate: Date | undefined;
  name: string | undefined;
  artworkId: string | undefined;
  smallArtworkUrl: string | undefined;
  largeArtworkUrl: string | undefined;

  constructor(genreDto: GenreDto) {
    this.id = genreDto.id;
    this.creationDate = new Date(genreDto.creationDate);
    this.updateDate = genreDto.updateDate ? new Date(genreDto.updateDate) : undefined;
    this.name = genreDto.name;
    this.artworkId = genreDto.artworkId;
    this.smallArtworkUrl = this.artworkId ? '/api/file/artwork/small/' + this.artworkId : undefined;
    this.largeArtworkUrl = this.artworkId ? '/api/file/artwork/large/' + this.artworkId : undefined;
  }
}

export class Artist {

  id: string;
  creationDate: Date;
  updateDate: Date | undefined;
  name: string | undefined;
  artworkId: string | undefined;
  smallArtworkUrl: string | undefined;
  largeArtworkUrl: string | undefined;
  genres: Genre[];
  discoveryData: ArtistDiscoveryData | undefined;

  constructor(artistDto: ArtistDto, discoveryData?: ArtistDiscoveryDataDto) {
    this.id = artistDto.id;
    this.creationDate = new Date(artistDto.creationDate);
    this.updateDate = artistDto.updateDate ? new Date(artistDto.updateDate) : undefined;
    this.name = artistDto.name;
    this.artworkId = artistDto.artworkId;
    this.smallArtworkUrl = this.artworkId ? '/api/file/artwork/small/' + this.artworkId : undefined;
    this.largeArtworkUrl = this.artworkId ? '/api/file/artwork/large/' + this.artworkId : undefined;
    this.genres = artistDto.genres.map(genreDto => new Genre(genreDto));
    if (discoveryData !== undefined) {
      this.discoveryData = new ArtistDiscoveryData(discoveryData);
    }
  }

  static equals(artist1: Artist | undefined, artist2: Artist | undefined) {
    if (artist1 === artist2) {
      return true;
    }
    if (!artist1 || !artist2) {
      return false;
    }
    return artist1.id === artist2.id;
  }

  static compareByName(artist1: Artist, artist2: Artist): number {
    const name1 = (artist1.name ?? '').replace(/^the\s+/i, '');
    const name2 = (artist2.name ?? '').replace(/^the\s+/i, '');
    return NAME_COLLATOR.compare(name1, name2);
  }

  static compareByModificationDate(artist1: Artist, artist2: Artist): number {
    const artistDate1 = artist1.updateDate ? artist1.updateDate : artist1.creationDate;
    const artistDate2 = artist2.updateDate ? artist2.updateDate : artist2.creationDate;
    if (artistDate1 > artistDate2) {
      return 1;
    }
    if (artistDate1 < artistDate2) {
      return -1;
    }
    return 0;
  }
}

export class ArtistDiscoveryData {

  spotifyArtistId: string | undefined;
  countryCode: string | undefined;
  overrideCountryCode: CountryCode | null;
  topSongIds: string[];
  avatarExternalImageId: string | undefined;
  avatarExternalImageUrl: string | undefined;

  constructor(dto: ArtistDiscoveryDataDto) {
    this.spotifyArtistId = dto.spotifyArtistId;
    this.countryCode = dto.countryCode;
    this.overrideCountryCode = dto.overrideCountryCode ?? null;
    this.topSongIds = dto.topSongIds ?? [];
    this.avatarExternalImageId = dto.avatarExternalImageId;
    this.avatarExternalImageUrl = this.avatarExternalImageId ? '/api/file/externalImage/' + this.avatarExternalImageId : undefined;
  }

  get effectiveCountryCode(): string | undefined {
    return this.overrideCountryCode ?? this.countryCode;
  }
}

export class ArtistBiography {

  artist: Artist;
  imageUrl: string | undefined;
  faces: ImageFaceDto[] | undefined;
  text: string | undefined;
  links: ArtistBiographyDto.Link[];
  similarArtists: Artist[];

  constructor(dto: ArtistBiographyDto) {
    this.artist = new Artist(dto.artist.artist, dto.artist.discoveryData);
    this.imageUrl = dto.externalImageId ? '/api/file/externalImage/' + dto.externalImageId : undefined;
    this.faces = dto.faces;
    this.text = dto.text;
    this.links = dto.links;
    this.similarArtists = dto.similarArtists.map(artist => new Artist(artist.artist, artist.discoveryData));
  }
}

export class ArtistSongs {

  artist: Artist;
  albumSongs: AlbumSongs[];

  constructor(artistSongsDto: ArtistSongsDto) {
    this.artist = new Artist(artistSongsDto.artist.artist, artistSongsDto.artist.discoveryData);
    this.albumSongs = artistSongsDto.albumSongs
      .map(albumSongsDto => new AlbumSongs(albumSongsDto, this.artist));
  }
}

export class SearchResult {

  artists: Artist[];
  albums: Album[];
  songs: Song[];

  constructor(searchResultDto: SearchResultDto) {
    this.artists = searchResultDto.artists.map(artist =>
      new Artist(artist.artist, artist.discoveryData));
    this.albums = searchResultDto.albumDetails.map(albumDetails =>
      new Album(albumDetails.album, new Artist(albumDetails.artist)));
    this.songs = searchResultDto.songDetails.map(songDetails =>
      new Song(
        songDetails.song,
        new Album(
          songDetails.albumDetails.album,
          new Artist(songDetails.albumDetails.artist)
        )
      ));
  }
}

export class Playlist {

  id: string;
  creationDate: Date;
  updateDate: Date | undefined;
  name: string | undefined;
  type: PlaylistDto.Type;

  constructor(dto: PlaylistDto) {
    this.id = dto.id;
    this.creationDate = new Date(dto.creationDate);
    this.updateDate = dto.updateDate ? new Date(dto.updateDate) : undefined;
    this.name = dto.name;
    this.type = dto.type;
  }
}

export class PlaylistSong {

  id: string;
  creationDate: Date;
  song: Song;

  constructor(dto: PlaylistSongDto) {
    this.id = dto.id;
    this.creationDate = new Date(dto.creationDate);
    this.song = new Song(dto.song.song, new Album(dto.song.albumDetails.album, new Artist(dto.song.albumDetails.artist)));
  }
}

export class PlaylistSongs {

  playlist: Playlist;
  songs: PlaylistSong[];

  constructor(dto: PlaylistSongsDto) {
    this.playlist = new Playlist(dto.playlist);
    this.songs = dto.songs.map(song => new PlaylistSong(song));
  }
}

export class PlaybackHistorySong {

  id: string;
  creationDate: Date;
  song: Song;

  constructor(dto: PlaybackHistorySongDto) {
    this.id = dto.id;
    this.creationDate = new Date(dto.creationDate);
    this.song = new Song(dto.song.song, new Album(dto.song.albumDetails.album, new Artist(dto.song.albumDetails.artist)));
  }
}

export class PlaybackHistoryStatistics {

  totalCount: number;

  constructor(dto: PlaybackHistoryDto.Statistics) {
    this.totalCount = dto.totalCount;
  }
}

export class PlaybackHistory {

  songs: PlaybackHistorySong[];
  statistics: PlaybackHistoryStatistics;

  constructor(dto: PlaybackHistoryDto) {
    this.songs = dto.songs.map(next => new PlaybackHistorySong(next));
    this.statistics = new PlaybackHistoryStatistics(dto.statistics);
  }
}
