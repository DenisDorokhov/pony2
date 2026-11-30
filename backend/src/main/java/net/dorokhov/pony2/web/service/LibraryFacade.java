package net.dorokhov.pony2.web.service;

import net.dorokhov.pony2.api.library.domain.*;
import net.dorokhov.pony2.api.library.service.ArtworkThumbnailMaintenanceService;
import net.dorokhov.pony2.api.library.service.LibrarySearchService;
import net.dorokhov.pony2.api.library.service.LibraryService;
import net.dorokhov.pony2.api.user.domain.User;
import net.dorokhov.pony2.web.dto.*;
import net.dorokhov.pony2.web.service.exception.ObjectNotFoundException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;

import static java.util.stream.Collectors.toList;

@Service
public class LibraryFacade {

    private final static int SEARCH_RESULT_COUNT = 20;

    private final LibraryService libraryService;
    private final LibrarySearchService librarySearchService;
    private final ArtworkThumbnailMaintenanceService artworkThumbnailMaintenanceService;
    private final UserContext userContext;

    public LibraryFacade(
            LibraryService libraryService,
            LibrarySearchService librarySearchService,
            ArtworkThumbnailMaintenanceService artworkThumbnailMaintenanceService,
            UserContext userContext
    ) {
        this.libraryService = libraryService;
        this.librarySearchService = librarySearchService;
        this.artworkThumbnailMaintenanceService = artworkThumbnailMaintenanceService;
        this.userContext = userContext;
    }

    @Transactional(readOnly = true)
    public List<SongDetailsDto> getSongs(List<String> songIds) {
        return libraryService.getSongsByIds(songIds).stream()
                .map(songs -> SongDetailsDto.of(songs, ArtistAlbumDto::of, isAdmin()))
                .collect(toList());
    }

    private boolean isAdmin() {
        return userContext.getAuthenticatedUser().getRoles().contains(User.Role.ADMIN);
    }

    @Transactional(readOnly = true)
    public List<ArtistDetailsDto> getArtists() {
        List<Artist> artists = libraryService.getArtists().stream().sorted().toList();
        Map<String, ArtistDiscoveryData> discoveryData = libraryService.getArtistDiscoveryData(
                artists.stream().map(Artist::getId).toList());
        return artists.stream()
                .map(artist -> ArtistDetailsDto.of(artist, discoveryData.get(artist.getId())))
                .toList();
    }

    @Transactional(readOnly = true)
    public List<ArtistDto> getArtists(int size, int offset) {
        return libraryService.getArtists(size, offset).stream()
                .map(ArtistDto::of)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<AlbumSongDetailsDto> getAlbums(int size, int offset) {
        return libraryService.getAlbums(size, offset).stream()
                .map(album -> AlbumSongDetailsDto.of(album, ArtistAlbumDto::of, isAdmin()))
                .toList();
    }

    @Transactional(readOnly = true)
    public ArtistSongsDto getArtistSongs(String artistId) throws ObjectNotFoundException {
        Artist artist = libraryService.getArtistById(artistId).orElse(null);
        if (artist == null) {
            throw new ObjectNotFoundException(Artist.class, artistId);
        }
        return toArtistSongsDto(artist);
    }

    private ArtistSongsDto toArtistSongsDto(Artist artist) {
        boolean admin = isAdmin();
        return ArtistSongsDto.of(
                artist,
                libraryService.getArtistDiscoveryData(artist.getId()).orElse(null),
                album -> AlbumSongsDto.of(
                        album,
                        libraryService.getAlbumDiscoveryData(album.getId()).orElse(null),
                        admin));
    }

    @Transactional(readOnly = true)
    public ArtistSongsDto getArtistSongsByAlbum(String albumId) throws ObjectNotFoundException {
        Album album = libraryService.getAlbumById(albumId)
                .orElseThrow(() -> new ObjectNotFoundException(Album.class, albumId));
        return toArtistSongsDto(album.getArtist());
    }

    @Transactional(readOnly = true)
    public ArtistBiographyDto getArtistBiography(String artistId) throws ObjectNotFoundException {
        Artist artist = libraryService.getArtistById(artistId)
                .orElseThrow(() -> new ObjectNotFoundException(Artist.class, artistId));
        ArtistBiographyData biography = libraryService.getArtistBiographyData(artistId).orElse(null);
        List<Artist> similarArtists = List.of();
        if (biography != null) {
            similarArtists = libraryService.getArtistsBySpotifyIds(biography.similarArtistSpotifyIds()).stream()
                    .filter(similarArtist -> !artistId.equals(similarArtist.getId()))
                    .toList();
        }
        Map<String, ArtistDiscoveryData> discoveryData = libraryService.getArtistDiscoveryData(
                similarArtists.stream().map(Artist::getId).toList());
        return ArtistBiographyDto.of(toArtistDetailsDto(artist), biography)
                .setSimilarArtists(similarArtists.stream()
                        .map(similarArtist -> ArtistDetailsDto.of(similarArtist, discoveryData.get(similarArtist.getId())))
                        .toList());
    }

    private ArtistDetailsDto toArtistDetailsDto(Artist artist) {
        return ArtistDetailsDto.of(artist, libraryService.getArtistDiscoveryData(artist.getId()).orElse(null));
    }

    @Transactional(readOnly = true)
    public List<GenreDto> getGenres() {
        return libraryService.getGenres().stream()
                .sorted()
                .map(GenreDto::of)
                .collect(toList());
    }

    @Transactional(readOnly = true)
    public SearchResultDto search(String query) {
        List<Genre> genres = librarySearchService.searchGenres(LibrarySearchQuery.of(query), SEARCH_RESULT_COUNT);
        List<Artist> artists = librarySearchService.searchArtists(LibrarySearchQuery.of(query), SEARCH_RESULT_COUNT);
        List<Album> albums = librarySearchService.searchAlbums(LibrarySearchQuery.of(query), SEARCH_RESULT_COUNT);
        List<Song> songs = librarySearchService.searchSongs(LibrarySearchQuery.of(query), SEARCH_RESULT_COUNT);
        Map<String, ArtistDiscoveryData> discoveryData = libraryService.getArtistDiscoveryData(
                artists.stream().map(Artist::getId).toList());
        return SearchResultDto.of(genres, artists, albums, songs,
                artist -> ArtistDetailsDto.of(artist, discoveryData.get(artist.getId())), ArtistAlbumDto::of, isAdmin());
    }

    @Transactional(readOnly = true)
    public List<SongDetailsDto> getRandomSongs(RandomSongsRequestDto request) {
        return libraryService.getRandomSongs(request.convert()).stream()
                .map(songs -> SongDetailsDto.of(songs, ArtistAlbumDto::of, isAdmin()))
                .collect(toList());
    }

    public void reBuildSearchIndexAsync() {
        librarySearchService.reIndexAsync();
    }

    public void reGenerateArtworkThumbnailsAsync() {
        artworkThumbnailMaintenanceService.reGenerateThumbnailsAsync();
    }

    @Transactional(readOnly = true)
    public AlbumSongDetailsDto getAlbumSongDetails(String id) throws ObjectNotFoundException {
        return libraryService.getAlbumById(id).map(album -> AlbumSongDetailsDto.of(album, ArtistAlbumDto::of, isAdmin()))
                .orElseThrow(() -> new ObjectNotFoundException(Album.class, id));
    }

    @Transactional(readOnly = true)
    public ArtistDto getArtist(String id) throws ObjectNotFoundException {
        return libraryService.getArtistById(id).map(ArtistDto::of)
                .orElseThrow(() -> new ObjectNotFoundException(Artist.class, id));
    }

    @Transactional(readOnly = true)
    public SongDetailsDto getSong(String id) throws ObjectNotFoundException {
        return libraryService.getSongById(id).map(song -> SongDetailsDto.of(song, ArtistAlbumDto::of, isAdmin()))
                .orElseThrow(() -> new ObjectNotFoundException(Artist.class, id));
    }

    @Transactional(readOnly = true)
    public List<SongDetailsDto> getSongs(int size, int offset) {
        return libraryService.getSongs(size, offset).stream()
                .map(song -> SongDetailsDto.of(song, ArtistAlbumDto::of, isAdmin()))
                .toList();
    }
}
