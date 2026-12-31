package net.dorokhov.pony2.web.controller;

import net.dorokhov.pony2.ApiTemplate;
import net.dorokhov.pony2.InstallingIntegrationTest;
import net.dorokhov.pony2.api.config.service.ConfigService;
import net.dorokhov.pony2.api.config.service.command.ConfigSetUpdateCommand;
import net.dorokhov.pony2.api.library.domain.*;
import net.dorokhov.pony2.api.library.service.ScanJobService;
import net.dorokhov.pony2.api.library.service.exception.ConcurrentLibraryJobException;
import net.dorokhov.pony2.api.user.domain.User;
import net.dorokhov.pony2.api.user.service.UserService;
import net.dorokhov.pony2.api.user.service.command.UserCreationCommand;
import net.dorokhov.pony2.api.user.service.exception.DuplicateEmailException;
import net.dorokhov.pony2.common.JsonConverter;
import net.dorokhov.pony2.core.library.repository.AlbumRepository;
import net.dorokhov.pony2.core.library.repository.ArtistDiscoveryRepository;
import net.dorokhov.pony2.core.library.repository.ArtistRepository;
import net.dorokhov.pony2.core.library.repository.DiscoveryJobRepository;
import net.dorokhov.pony2.core.library.repository.DiscoveryTaskRepository;
import net.dorokhov.pony2.core.library.repository.ExternalImageRepository;
import net.dorokhov.pony2.core.library.repository.GenreRepository;
import net.dorokhov.pony2.core.library.repository.SongRepository;
import net.dorokhov.pony2.core.library.service.artwork.ArtworkStorage;
import net.dorokhov.pony2.core.library.service.artwork.command.FileArtworkStorageCommand;
import net.dorokhov.pony2.web.dto.*;
import net.dorokhov.pony2.web.dto.ErrorDto.Code;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;

import java.io.IOException;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.IntStream;

import static java.util.Objects.requireNonNull;
import static net.dorokhov.pony2.test.ExternalImageFixtures.externalImage;
import static net.dorokhov.pony2.test.SongFixtures.song;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

public class LibraryControllerTest extends InstallingIntegrationTest {

    private static final Resource IMAGE_RESOURCE = new ClassPathResource("image.png");

    @Autowired
    private ApiTemplate apiTemplate;
    @Autowired
    private ConfigService configService;

    @Autowired
    private GenreRepository genreRepository;
    @Autowired
    private ArtistRepository artistRepository;
    @Autowired
    private AlbumRepository albumRepository;
    @Autowired
    private SongRepository songRepository;
    @Autowired
    private ArtistDiscoveryRepository artistDiscoveryRepository;
    @Autowired
    private ExternalImageRepository externalImageRepository;
    @Autowired
    private DiscoveryJobRepository discoveryJobRepository;
    @Autowired
    private DiscoveryTaskRepository discoveryTaskRepository;
    @Autowired
    private JdbcTemplate jdbcTemplate;
    @Autowired
    private ArtworkStorage artworkStorage;

    @Autowired
    private ScanJobService scanJobService;

    private Genre genre1;
    private Genre genre2;

    private Artist artist1;
    private Artist artist2;

    private Album album1_1;
    private Album album1_2;
    private Album album2_1;

    private Song song1_1_1;
    private Song song1_1_2;
    private Song song1_2_1;
    private Song song2_1_1;

    @BeforeEach
    @SuppressWarnings("ResultOfMethodCallIgnored")
    public void setUp() {
        getTransactionTemplate().execute(transactionStatus -> {

            ArtworkFiles artworkFiles;
            try {
                artworkFiles = artworkStorage.getOrSave(new FileArtworkStorageCommand(IMAGE_RESOURCE.getURI(), IMAGE_RESOURCE.getFile()));
            } catch (IOException e) {
                throw new RuntimeException(e);
            }

            genre1 = genreRepository.save(new Genre()
                    .setArtwork(artworkFiles.getArtwork())
                    .setName("foo genre1"));
            genre2 = genreRepository.save(new Genre()
                    .setArtwork(artworkFiles.getArtwork())
                    .setName("foo genre2"));

            artist1 = new Artist()
                    .setArtwork(artworkFiles.getArtwork())
                    .setName("foo artist1");
            artist1.setGenres(List.of(new ArtistGenre()
                    .setArtist(artist1)
                    .setGenre(genre1)));
            artist1 = artistRepository.save(artist1);
            artist2 = new Artist()
                    .setArtwork(artworkFiles.getArtwork())
                    .setName("foo artist2");
            artist2.setGenres(List.of(new ArtistGenre()
                    .setArtist(artist2)
                    .setGenre(genre2)));
            artist2 = artistRepository.save(artist2);

            album1_1 = albumRepository.save(new Album()
                    .setYear(1986)
                    .setArtwork(artworkFiles.getArtwork())
                    .setName("foo album1_1")
                    .setArtist(artist1));
            album1_2 = albumRepository.save(new Album()
                    .setYear(1986)
                    .setArtwork(artworkFiles.getArtwork())
                    .setName("foo album1_2")
                    .setArtist(artist1));
            album2_1 = albumRepository.save(new Album()
                    .setYear(1986)
                    .setArtwork(artworkFiles.getArtwork())
                    .setName("foo album2_1")
                    .setArtist(artist2));

            song1_1_1 = songRepository.save(song()
                    .setCreationDate(null)
                    .setUpdateDate(null)
                    .setArtistName("bar")
                    .setArtwork(artworkFiles.getArtwork())
                    .setPath("song1_1_1")
                    .setName("foo song1_1_1")
                    .setAlbum(album1_1)
                    .setGenre(genre1));
            song1_1_1.getAlbum().getArtist(); // Pre-fetch.
            song1_1_1.getGenre(); // Pre-fetch.

            song1_1_2 = songRepository.save(song()
                    .setCreationDate(null)
                    .setUpdateDate(null)
                    .setArtistName("bar")
                    .setArtwork(artworkFiles.getArtwork())
                    .setPath("song1_1_2")
                    .setName("foo song1_1_2")
                    .setAlbum(album1_1)
                    .setGenre(genre1));
            song1_1_2.getAlbum().getArtist(); // Pre-fetch.
            song1_1_2.getGenre(); // Pre-fetch.

            song1_2_1 = songRepository.save(song()
                    .setCreationDate(null)
                    .setUpdateDate(null)
                    .setArtistName("bar")
                    .setArtwork(artworkFiles.getArtwork())
                    .setPath("song1_2_1")
                    .setName("foo song1_2_1")
                    .setAlbum(album1_2)
                    .setGenre(genre1));
            song1_2_1.getAlbum().getArtist(); // Pre-fetch.
            song1_2_1.getGenre(); // Pre-fetch.

            song2_1_1 = songRepository.save(song()
                    .setCreationDate(null)
                    .setUpdateDate(null)
                    .setArtistName("bar")
                    .setArtwork(artworkFiles.getArtwork())
                    .setPath("song2_1_1")
                    .setName("foo song2_1_1")
                    .setAlbum(album2_1)
                    .setGenre(genre2));
            song2_1_1.getAlbum().getArtist(); // Pre-fetch.
            song2_1_1.getGenre(); // Pre-fetch.

            return null;
        });
    }

    @Test
    public void shouldGetSongs() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();
        
        ResponseEntity<SongDetailsDto[]> response = apiTemplate.getRestClient().post()
                .uri("/api/library/songs/fetchByIds")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .body(List.of(song1_1_1.getId(), song2_1_1.getId(), 1000L))
                .retrieve()
                .toEntity(SongDetailsDto[].class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(response.getBody()).satisfies(list -> {
            assertThat(list).hasSize(2);
            assertThat(list[0]).satisfies(songDetailsDto -> {
                checkArtistDto(songDetailsDto.getAlbumDetails().getArtist(), artist1);
                checkAlbumDto(songDetailsDto.getAlbumDetails().getAlbum(), album1_1);
                checkSongDto(songDetailsDto.getSong(), song1_1_1);
            });
            assertThat(list[1]).satisfies(songDetailsDto -> {
                checkArtistDto(songDetailsDto.getAlbumDetails().getArtist(), artist2);
                checkAlbumDto(songDetailsDto.getAlbumDetails().getAlbum(), album2_1);
                checkSongDto(songDetailsDto.getSong(), song2_1_1);
            });
        });
    }

    @Test
    public void shouldReturnSongPathToNonAdmin(@Autowired UserService userService) throws DuplicateEmailException {
        User user = userService.create(new UserCreationCommand().setName("User").setEmail("user@example.com")
                .setPassword("foobar").setRoles(Set.of(User.Role.USER)));
        AuthenticationDto authentication = apiTemplate.authenticate(user.getEmail(), "foobar");

        SongDetailsDto[] songs = apiTemplate.getRestClient().post()
                .uri("/api/library/songs/fetchByIds")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .body(List.of(song1_1_1.getId()))
                .retrieve()
                .body(SongDetailsDto[].class);

        assertThat(songs).singleElement().satisfies(details ->
                assertThat(details.getSong().getPath()).isEqualTo(song1_1_1.getPath()));
    }

    @Test
    public void shouldGetArtists() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<ArtistDetailsDto[]> response = apiTemplate.getRestClient().get()
                .uri("/api/library/artists")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ArtistDetailsDto[].class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(response.getBody()).satisfies(artists -> {
            assertThat(artists).hasSize(2);
            checkArtistDto(artists[0].getArtist(), artist1);
            checkArtistDto(artists[1].getArtist(), artist2);
        });
    }

    @Test
    public void shouldGetArtistSongs() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<ArtistSongsDto> response = apiTemplate.getRestClient().get()
                .uri("/api/library/artistSongs/{artistId}", artist1.getId())
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ArtistSongsDto.class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(response.getBody()).satisfies(artistSongs -> {
            checkArtistDto(artistSongs.getArtist().getArtist(), artist1);
            assertThat(artistSongs.getArtist().getDiscoveryData()).isNull();
            assertThat(artistSongs.getAlbumSongs()).allSatisfy(album ->
                    assertThat(album.getAlbum().getDiscoveryData()).isNull());
            assertThat(artistSongs.getAlbumSongs()).satisfies(albums -> {
                assertThat(albums).hasSize(2);
                assertThat(albums.get(0)).satisfies(album -> {
                    checkAlbumDto(album.getAlbum().getAlbum(), album1_1);
                    assertThat(album.getSongs()).satisfies(songs -> {
                        assertThat(songs).hasSize(2);
                        checkSongDto(songs.get(0), song1_1_1);
                        checkSongDto(songs.get(1), song1_1_2);
                    });
                });
                assertThat(albums.get(1)).satisfies(album -> {
                    checkAlbumDto(album.getAlbum().getAlbum(), album1_2);
                    assertThat(album.getSongs()).satisfies(songs -> {
                        assertThat(songs).hasSize(1);
                        checkSongDto(songs.getFirst(), song1_2_1);
                    });
                });
            });
        });
    }

    @Test
    public void shouldGetArtistSongsByAlbum() {
        enableLlm();
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<JsonNode> artistResponse = apiTemplate.getRestClient().get()
                .uri("/api/library/artistSongs/{artistId}", artist1.getId())
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(JsonNode.class);
        ResponseEntity<JsonNode> albumResponse = apiTemplate.getRestClient().get()
                .uri("/api/library/artistSongs/byAlbum/{albumId}", album1_2.getId())
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(JsonNode.class);

        assertThat(artistResponse.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(albumResponse.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(albumResponse.getBody()).isEqualTo(artistResponse.getBody());
        assertThat(requireNonNull(albumResponse.getBody()).path("albumSongs").size()).isEqualTo(2);
    }

    @Test
    public void shouldIncludeEmptyDiscoveryDataInArtistSongsResponse() {
        enableLlm();
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<String> response = apiTemplate.getRestClient().get()
                .uri("/api/library/artistSongs/{artistId}", artist1.getId())
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(String.class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        JsonNode artistSongs = JsonConverter.fromJson(requireNonNull(response.getBody()), JsonNode.class);
        assertThat(artistSongs.has("artistDiscoveryData")).isFalse();
        assertThat(artistSongs.path("artist").path("artist").path("id").asString()).isEqualTo(artist1.getId());
        assertThat(artistSongs.path("artist").path("artist").has("discoveryData")).isFalse();
        JsonNode artistDiscoveryData = artistSongs.path("artist").path("discoveryData");
        assertThat(artistDiscoveryData.has("countryCode")).isFalse();
        assertThat(artistDiscoveryData.has("biographyAvailable")).isFalse();
        assertThat(artistDiscoveryData.path("topSongIds").isArray()).isTrue();
        assertThat(artistDiscoveryData.path("topSongIds").size()).isZero();
        JsonNode albumSongs = artistSongs.path("albumSongs").get(0);
        assertThat(albumSongs.has("albumDiscoveryData")).isFalse();
        assertThat(albumSongs.path("album").path("album").path("id").asString()).isEqualTo(album1_1.getId());
        assertThat(albumSongs.path("album").path("album").has("discoveryData")).isFalse();
        JsonNode albumDiscoveryData = albumSongs.path("album").path("discoveryData");
        assertThat(albumDiscoveryData.has("releaseType")).isFalse();
        assertThat(albumDiscoveryData.has("releaseDate")).isFalse();
        assertThat(albumDiscoveryData.has("topSongIds")).isFalse();
    }

    @Test
    void shouldGetArtistBiographyWithSpotifyArtistId() {
        enableLlm();
        ExternalImage image = externalImageRepository.save(externalImage());
        artistDiscoveryRepository.save(new ArtistDiscovery().setArtist(artist1).setBioExternalImage(image)
                .setSpotifyArtistId("spotify-artist"));
        DiscoveryJob job = discoveryJobRepository.save(new DiscoveryJob().setType(DiscoveryType.FULL).setStatus(DiscoveryJob.Status.COMPLETE));
        discoveryTaskRepository.save(new DiscoveryTask().setJob(job).setArtist(artist1)
                .setType(DiscoveryTaskType.SPOTIFY_ARTIST_DATA).setStatus(DiscoveryTask.Status.COMPLETE)
                .setResult(JsonConverter.toJson(Map.of("biography", "Biography\n\nParagraph two", "links",
                        List.of(Map.of("title", "Instagram", "url", "https://instagram.com/artist"))))));
        discoveryTaskRepository.save(new DiscoveryTask().setJob(job).setArtist(artist1)
                .setType(DiscoveryTaskType.ARTIST_BIO_IMAGE_FACES).setStatus(DiscoveryTask.Status.COMPLETE)
                .setResult(JsonConverter.toJson(Map.of("externalImageId", image.getId(), "analysisKey", "key",
                        "faces", List.of(new ImageFace(.1, .2, .3, .4))))));
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<ArtistBiographyDto> response = apiTemplate.getRestClient().get()
                .uri("/api/library/artistBiography/{artistId}", artist1.getId())
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ArtistBiographyDto.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        ArtistBiographyDto biography = requireNonNull(response.getBody());
        assertThat(biography.getArtist().getArtist().getId()).isEqualTo(artist1.getId());
        assertThat(biography.getArtist().getDiscoveryData().getSpotifyArtistId()).isEqualTo("spotify-artist");
        assertThat(biography.getExternalImageId()).isEqualTo(image.getId());
        assertThat(biography.getText()).isEqualTo("Biography\n\nParagraph two");
        assertThat(biography.getFaces()).containsExactly(new ImageFaceDto(.1, .2, .3, .4));
        assertThat(biography.getLinks()).containsExactly(new ArtistBiographyDto.Link(ArtistBiographyData.LinkType.INSTAGRAM, "https://instagram.com/artist"));
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void shouldAllowLinksOnlyBiographyAndDiscardFacesFromAnotherImage(boolean linksAvailable) {
        enableLlm();
        ExternalImage image = externalImageRepository.save(externalImage());
        artistDiscoveryRepository.save(new ArtistDiscovery().setArtist(artist1).setBioExternalImage(image));
        DiscoveryJob job = discoveryJobRepository.save(new DiscoveryJob().setType(DiscoveryType.FULL).setStatus(DiscoveryJob.Status.COMPLETE));
        discoveryTaskRepository.save(new DiscoveryTask().setJob(job).setArtist(artist1)
                .setType(DiscoveryTaskType.SPOTIFY_ARTIST_DATA).setStatus(DiscoveryTask.Status.COMPLETE)
                .setResult(JsonConverter.toJson(Map.of("links", linksAvailable
                        ? List.of(Map.of("title", "Wikipedia", "url", "https://en.wikipedia.org/wiki/Artist")) : List.of()))));
        discoveryTaskRepository.save(new DiscoveryTask().setJob(job).setArtist(artist1)
                .setType(DiscoveryTaskType.ARTIST_BIO_IMAGE_FACES).setStatus(DiscoveryTask.Status.COMPLETE)
                .setResult(JsonConverter.toJson(Map.of("externalImageId", "old-image", "faces", List.of(new ImageFace(.1, .2, .3, .4))))));
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ArtistBiographyDto biography = requireNonNull(apiTemplate.getRestClient().get()
                .uri("/api/library/artistBiography/{artistId}", artist1.getId())
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ArtistBiographyDto.class).getBody());

        assertThat(biography.getArtist().getDiscoveryData().getSpotifyArtistId()).isNull();
        assertThat(biography.getFaces()).isNull();
        assertThat(biography.getText()).isNull();
        assertThat(biography.getLinks()).hasSize(linksAvailable ? 1 : 0);
    }

    @Test
    void shouldGetBiographyWithoutDiscoveryDataWhenDisabled() {
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();
        ArtistBiographyDto biography = requireNonNull(apiTemplate.getRestClient().get()
                .uri("/api/library/artistBiography/{artistId}", artist1.getId())
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ArtistBiographyDto.class).getBody());

        assertThat(biography.getArtist().getArtist().getId()).isEqualTo(artist1.getId());
        assertThat(biography.getArtist().getDiscoveryData()).isNull();
        assertThat(biography.getLinks()).isEmpty();
        assertThat(biography.getText()).isNull();
        assertThat(biography.getExternalImageId()).isNull();
        assertThat(biography.getSimilarArtists()).isEmpty();
    }

    @Test
    void shouldResolveSimilarArtistsInSpotifyOrderWithDiscoveryDetails() {
        enableLlm();
        ExternalImage avatar = externalImageRepository.save(externalImage());
        artistDiscoveryRepository.save(new ArtistDiscovery().setArtist(artist1).setSpotifyArtistId("self"));
        artistDiscoveryRepository.save(new ArtistDiscovery().setArtist(artist2).setSpotifyArtistId("second")
                .setCountryCode("DE").setAvatarExternalImage(avatar));
        Artist sharedZ = artistRepository.save(new Artist().setName("Z"));
        Artist sharedA = artistRepository.save(new Artist().setName("A"));
        artistDiscoveryRepository.save(new ArtistDiscovery().setArtist(sharedZ).setSpotifyArtistId("shared"));
        artistDiscoveryRepository.save(new ArtistDiscovery().setArtist(sharedA).setSpotifyArtistId("shared"));
        DiscoveryJob job = discoveryJobRepository.save(new DiscoveryJob().setType(DiscoveryType.FULL).setStatus(DiscoveryJob.Status.COMPLETE));
        discoveryTaskRepository.save(new DiscoveryTask().setJob(job).setArtist(artist1)
                .setType(DiscoveryTaskType.SPOTIFY_ARTIST_DATA).setStatus(DiscoveryTask.Status.COMPLETE)
                .setResult(JsonConverter.toJson(Map.of("biography", "Biography", "similarArtists", List.of(
                        Map.of("id", "second"), Map.of("id", "missing"), Map.of("id", "shared"),
                        Map.of("id", "second"), Map.of("id", "self"))))));
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ArtistBiographyDto biography = requireNonNull(apiTemplate.getRestClient().get()
                .uri("/api/library/artistBiography/{artistId}", artist1.getId())
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ArtistBiographyDto.class).getBody());

        assertThat(biography.getSimilarArtists()).extracting(dto -> dto.getArtist().getId())
                .containsExactly(artist2.getId(), sharedA.getId(), sharedZ.getId());
        ArtistDiscoveryDataDto discoveryData = biography.getSimilarArtists().getFirst().getDiscoveryData();
        assertThat(discoveryData).isNotNull();
        assertThat(discoveryData.getSpotifyArtistId()).isEqualTo("second");
        assertThat(discoveryData.getCountryCode()).isEqualTo("DE");
        assertThat(discoveryData.getAvatarExternalImageId()).isEqualTo(avatar.getId());
    }

    @Test
    void shouldReturnAllFortyLocalSimilarArtists() {
        enableLlm();
        List<Artist> similarArtists = getTransactionTemplate().execute(status -> IntStream.range(0, 40).mapToObj(index -> {
            Artist artist = artistRepository.save(new Artist().setName("Similar artist " + index));
            artistDiscoveryRepository.save(new ArtistDiscovery().setArtist(artist).setSpotifyArtistId("spotify-" + index));
            return artist;
        }).toList());
        DiscoveryJob job = discoveryJobRepository.save(new DiscoveryJob().setType(DiscoveryType.FULL).setStatus(DiscoveryJob.Status.COMPLETE));
        discoveryTaskRepository.save(new DiscoveryTask().setJob(job).setArtist(artist1)
                .setType(DiscoveryTaskType.SPOTIFY_ARTIST_DATA).setStatus(DiscoveryTask.Status.COMPLETE)
                .setResult(JsonConverter.toJson(Map.of("similarArtists",
                        IntStream.range(0, 40).mapToObj(index -> Map.of("id", "spotify-" + index)).toList()))));
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ArtistBiographyDto biography = requireNonNull(apiTemplate.getRestClient().get()
                .uri("/api/library/artistBiography/{artistId}", artist1.getId())
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ArtistBiographyDto.class).getBody());

        assertThat(biography.getArtist().getDiscoveryData().getSpotifyArtistId()).isNull();
        assertThat(biography.getText()).isNull();
        assertThat(biography.getLinks()).isEmpty();
        assertThat(biography.getSimilarArtists()).extracting(dto -> dto.getArtist().getId())
                .containsExactlyElementsOf(requireNonNull(similarArtists).stream().map(Artist::getId).toList());
    }

    @ParameterizedTest
    @CsvSource({"missing, second, self, false", "self, second, self, false", "second, second, self, true",
            "self, self, self, true", "second, second, , true"})
    void shouldExposeSpotifyArtistIdAndResolveLocalSimilarArtists(
            String similarSpotifyId, String localSpotifyId, String spotifyArtistId, boolean similarArtistAvailable) {
        enableLlm();
        artistDiscoveryRepository.save(new ArtistDiscovery().setArtist(artist1).setSpotifyArtistId(spotifyArtistId));
        artistDiscoveryRepository.save(new ArtistDiscovery().setArtist(artist2).setSpotifyArtistId(localSpotifyId));
        DiscoveryJob job = discoveryJobRepository.save(new DiscoveryJob().setType(DiscoveryType.FULL).setStatus(DiscoveryJob.Status.COMPLETE));
        discoveryTaskRepository.save(new DiscoveryTask().setJob(job).setArtist(artist1)
                .setType(DiscoveryTaskType.SPOTIFY_ARTIST_DATA).setStatus(DiscoveryTask.Status.COMPLETE)
                .setResult(JsonConverter.toJson(Map.of("similarArtists", List.of(Map.of("id", similarSpotifyId))))));
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ArtistBiographyDto biography = requireNonNull(apiTemplate.getRestClient().get()
                .uri("/api/library/artistBiography/{artistId}", artist1.getId())
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ArtistBiographyDto.class).getBody());

        assertThat(biography.getArtist().getDiscoveryData().getSpotifyArtistId()).isEqualTo(spotifyArtistId);
        assertThat(biography.getText()).isNull();
        assertThat(biography.getLinks()).isEmpty();
        assertThat(biography.getSimilarArtists()).hasSize(similarArtistAvailable ? 1 : 0);

        ArtistSongsDto artistSongs = requireNonNull(apiTemplate.getRestClient().get()
                .uri("/api/library/artistSongs/{artistId}", artist1.getId())
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ArtistSongsDto.class).getBody());
        assertThat(artistSongs.getArtist().getDiscoveryData().getSpotifyArtistId()).isEqualTo(spotifyArtistId);

        ArtistDetailsDto[] artists = requireNonNull(apiTemplate.getRestClient().get()
                .uri("/api/library/artists")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ArtistDetailsDto[].class).getBody());
        assertThat(artists).filteredOn(artist -> artist.getArtist().getId().equals(artist1.getId()))
                .singleElement().satisfies(artist -> assertThat(artist.getDiscoveryData().getSpotifyArtistId()).isEqualTo(spotifyArtistId));

        SearchResultDto search = requireNonNull(apiTemplate.getRestClient().get()
                .uri("/api/library/search?query=foo")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(SearchResultDto.class).getBody());
        assertThat(search.getArtists()).filteredOn(artist -> artist.getArtist().getId().equals(artist1.getId()))
                .singleElement().satisfies(artist -> assertThat(artist.getDiscoveryData().getSpotifyArtistId()).isEqualTo(spotifyArtistId));
    }

    @ParameterizedTest
    @ValueSource(strings = {"{}", "{\"similarArtists\":null}", "{\"similarArtists\":[]}",
            "{\"similarArtists\":[{\"id\":\"missing\"}]}"})
    void shouldReturnEmptySimilarArtistsWithoutLocalMatches(String result) {
        enableLlm();
        DiscoveryJob job = discoveryJobRepository.save(new DiscoveryJob().setType(DiscoveryType.FULL).setStatus(DiscoveryJob.Status.COMPLETE));
        discoveryTaskRepository.save(new DiscoveryTask().setJob(job).setArtist(artist1)
                .setType(DiscoveryTaskType.SPOTIFY_ARTIST_DATA).setStatus(DiscoveryTask.Status.COMPLETE).setResult(result));
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ArtistBiographyDto biography = requireNonNull(apiTemplate.getRestClient().get()
                .uri("/api/library/artistBiography/{artistId}", artist1.getId())
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ArtistBiographyDto.class).getBody());

        assertThat(biography.getArtist().getDiscoveryData().getSpotifyArtistId()).isNull();
        assertThat(biography.getSimilarArtists()).isEmpty();
    }

    @Test
    void shouldFailGettingBiographyOfUnknownArtist() {
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<ErrorDto> response = apiTemplate.getRestClient().get()
                .uri("/api/library/artistBiography/missing")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ErrorDto.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    }

    private void enableLlm() {
        configService.update(new ConfigSetUpdateCommand()
                .setLibraryFolders(configService.get().libraryFolders())
                .setDiscoveryEnabled(true).setLlmUrl("http://localhost/v1")
                .setLlmModel("model"));
    }

    @Test
    public void shouldGetArtistSongsWithLatestCompletedDiscoveryData() {
        enableLlm();
        ExternalImage externalImage = externalImageRepository.save(externalImage());
        artistDiscoveryRepository.save(new ArtistDiscovery().setArtist(artist1).setCountryCode("DE")
                .setBioExternalImage(externalImage).setAvatarExternalImage(externalImage));
        artistDiscoveryRepository.save(new ArtistDiscovery().setArtist(artist2).setCountryCode("GB"));
        DiscoveryJob job = discoveryJobRepository.save(new DiscoveryJob().setType(DiscoveryType.FULL).setStatus(DiscoveryJob.Status.FAILED));
        LocalDateTime date = LocalDateTime.of(2026, 10, 15, 12, 0);
        String single = JsonConverter.toJson(new MusicBrainzAlbumData("single", "Single", List.of(), null, "artist", List.of("US"), null, null, null, List.of()));
        String compilation = JsonConverter.toJson(new MusicBrainzAlbumData("compilation", "Album", List.of("Live", "Compilation"),
                "1986-10", "artist", List.of("US"), null, null, null, List.of()));
        String ep = JsonConverter.toJson(new MusicBrainzAlbumData("ep", "EP", List.of(), "1987", "artist", List.of("US"), null, null, null, List.of()));
        DiscoveryTask older = saveAlbumDiscoveryTask(album1_1, job, DiscoveryTaskType.MUSICBRAINZ_ALBUM_DATA,
                DiscoveryTask.Status.COMPLETE, date.minusHours(1), single);
        jdbcTemplate.update("UPDATE discovery_task SET update_date = ? WHERE id = ?", Timestamp.valueOf(date.plusHours(5)), older.getId());
        saveAlbumDiscoveryTask(album1_1, job, DiscoveryTaskType.MUSICBRAINZ_ALBUM_DATA, DiscoveryTask.Status.COMPLETE, date, compilation);
        saveAlbumDiscoveryTask(album1_1, job, DiscoveryTaskType.SPOTIFY_ARTIST_DATA, DiscoveryTask.Status.COMPLETE, date.plusHours(1), single);
        saveAlbumDiscoveryTask(album1_1, job, DiscoveryTaskType.MUSICBRAINZ_ALBUM_DATA, DiscoveryTask.Status.FAILED, date.plusHours(2), single);
        saveAlbumDiscoveryTask(album1_1, job, DiscoveryTaskType.MUSICBRAINZ_ALBUM_DATA, DiscoveryTask.Status.INTERRUPTED, date.plusHours(3), single);
        saveAlbumDiscoveryTask(album1_1, job, DiscoveryTaskType.MUSICBRAINZ_ALBUM_DATA, DiscoveryTask.Status.STARTED, date.plusHours(4), single);
        saveAlbumDiscoveryTask(album1_2, job, DiscoveryTaskType.MUSICBRAINZ_ALBUM_DATA, DiscoveryTask.Status.COMPLETE, date, ep);
        saveAlbumDiscoveryTask(album2_1, job, DiscoveryTaskType.MUSICBRAINZ_ALBUM_DATA, DiscoveryTask.Status.COMPLETE, date.plusHours(5), single);
        DiscoveryTask topTracks = discoveryTaskRepository.save(new DiscoveryTask().setJob(job).setArtist(artist1)
                .setType(DiscoveryTaskType.SPOTIFY_TOP_TRACKS).setStatus(DiscoveryTask.Status.COMPLETE)
                .setResult(JsonConverter.toJson(new String[]{song1_1_2.getId(), null, "missing", song1_2_1.getId(), song1_1_1.getId()})));
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<ArtistSongsDto> response = apiTemplate.getRestClient().get()
                .uri("/api/library/artistSongs/{artistId}", artist1.getId())
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ArtistSongsDto.class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        ArtistSongsDto artistSongs = requireNonNull(response.getBody());
        assertThat(artistSongs.getArtist().getDiscoveryData().getCountryCode()).isEqualTo("DE");
        assertThat(artistSongs.getArtist().getDiscoveryData().getAvatarExternalImageId()).isEqualTo(externalImage.getId());
        assertThat(artistSongs.getArtist().getDiscoveryData().getTopSongIds())
                .containsExactly(song1_1_2.getId(), song1_2_1.getId(), song1_1_1.getId());
        assertThat(artistSongs.getAlbumSongs()).extracting(album -> album.getAlbum().getDiscoveryData().getReleaseType())
                .containsExactly(AlbumDiscoveryData.ReleaseType.COMPILATION, AlbumDiscoveryData.ReleaseType.EP);
        assertThat(artistSongs.getAlbumSongs()).extracting(album -> album.getAlbum().getDiscoveryData().getReleaseDate())
                .containsExactly(LocalDateTime.of(1986, 10, 1, 0, 0), LocalDateTime.of(1987, 1, 1, 0, 0));

        ResponseEntity<ArtistDetailsDto[]> artistsResponse = apiTemplate.getRestClient().get()
                .uri("/api/library/artists")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ArtistDetailsDto[].class);
        assertThat(artistsResponse.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(requireNonNull(artistsResponse.getBody())).filteredOn(artist -> artist.getArtist().getId().equals(artist1.getId()))
                .singleElement().satisfies(artist -> {
                    assertThat(artist.getDiscoveryData().getCountryCode()).isEqualTo("DE");
                    assertThat(artist.getDiscoveryData().getTopSongIds())
                            .containsExactly(song1_1_2.getId(), song1_2_1.getId(), song1_1_1.getId());
                });

        ResponseEntity<SongDetailsDto[]> songsResponse = apiTemplate.getRestClient().post()
                .uri("/api/library/songs/fetchByIds")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .body(List.of(song1_1_1.getId()))
                .retrieve()
                .toEntity(SongDetailsDto[].class);
        assertThat(songsResponse.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(requireNonNull(songsResponse.getBody())).singleElement().satisfies(song -> {
            checkArtistDto(song.getAlbumDetails().getArtist(), artist1);
            checkAlbumDto(song.getAlbumDetails().getAlbum(), album1_1);
            JsonNode songJson = JsonConverter.fromJson(JsonConverter.toJson(song), JsonNode.class);
            assertThat(songJson.path("albumDetails").path("artist").has("discoveryData")).isFalse();
            assertThat(songJson.path("albumDetails").path("album").has("discoveryData")).isFalse();
        });

        configService.update(new ConfigSetUpdateCommand().setLibraryFolders(configService.get().libraryFolders()));

        ResponseEntity<String> disabledResponse = apiTemplate.getRestClient().get()
                .uri("/api/library/artistSongs/{artistId}", artist1.getId())
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(String.class);
        assertThat(disabledResponse.getStatusCode()).isSameAs(HttpStatus.OK);
        JsonNode disabledArtistSongs = JsonConverter.fromJson(requireNonNull(disabledResponse.getBody()), JsonNode.class);
        assertThat(disabledArtistSongs.path("artist").has("discoveryData")).isFalse();
        for (JsonNode albumSongs : disabledArtistSongs.path("albumSongs")) {
            assertThat(albumSongs.path("album").has("discoveryData")).isFalse();
        }

        enableLlm();
        ResponseEntity<ArtistSongsDto> enabledResponse = apiTemplate.getRestClient().get()
                .uri("/api/library/artistSongs/{artistId}", artist1.getId())
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ArtistSongsDto.class);
        assertThat(enabledResponse.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(requireNonNull(enabledResponse.getBody()).getArtist().getDiscoveryData().getCountryCode()).isEqualTo("DE");
        assertThat(requireNonNull(enabledResponse.getBody()).getAlbumSongs())
                .extracting(albumSongs -> albumSongs.getAlbum().getDiscoveryData().getReleaseType())
                .containsExactly(AlbumDiscoveryData.ReleaseType.COMPILATION, AlbumDiscoveryData.ReleaseType.EP);
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = "null")
    public void shouldReturnNullReleaseTypeWhenLatestCompletedDiscoveryResultIsEmpty(String result) {
        enableLlm();
        DiscoveryJob job = discoveryJobRepository.save(new DiscoveryJob().setType(DiscoveryType.ALBUM).setStatus(DiscoveryJob.Status.COMPLETE));
        LocalDateTime date = LocalDateTime.of(2026, 10, 15, 12, 0);
        String album = JsonConverter.toJson(new MusicBrainzAlbumData("album", "Album", List.of(), null, "artist", List.of(), null, null, null, List.of()));
        saveAlbumDiscoveryTask(album1_1, job, DiscoveryTaskType.MUSICBRAINZ_ALBUM_DATA, DiscoveryTask.Status.COMPLETE, date.minusHours(1), album);
        saveAlbumDiscoveryTask(album1_1, job, DiscoveryTaskType.MUSICBRAINZ_ALBUM_DATA, DiscoveryTask.Status.COMPLETE, date, result);
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<ArtistSongsDto> response = apiTemplate.getRestClient().get()
                .uri("/api/library/artistSongs/{artistId}", artist1.getId())
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ArtistSongsDto.class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(requireNonNull(response.getBody()).getAlbumSongs()).allSatisfy(albumSongs ->
                assertThat(albumSongs.getAlbum().getDiscoveryData().getReleaseType()).isNull());
    }

    private DiscoveryTask saveAlbumDiscoveryTask(Album album, DiscoveryJob job, DiscoveryTaskType type, DiscoveryTask.Status status,
                                                LocalDateTime creationDate, String result) {
        return getTransactionTemplate().execute(transactionStatus -> {
            DiscoveryTask task = discoveryTaskRepository.saveAndFlush(new DiscoveryTask().setJob(job).setAlbum(album).setType(type).setStatus(status)
                    .setResult(result));
            jdbcTemplate.update("UPDATE discovery_task SET creation_date = ? WHERE id = ?", Timestamp.valueOf(creationDate), task.getId());
            return task;
        });
    }

    @Test
    public void shouldFailGettingArtistSongsIfArtistIsNotFound() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<ErrorDto> response = apiTemplate.getRestClient().get()
                .uri("/api/library/artistSongs/1000")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ErrorDto.class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.NOT_FOUND);
        assertThat(response.getBody()).satisfies(error -> {
            assertThat(error.getCode()).isSameAs(Code.NOT_FOUND);
            assertThat(error.getArguments().get(0)).isEqualTo("Artist");
            assertThat(error.getArguments().get(1)).isEqualTo("1000");
        });
    }

    @Test
    public void shouldFailGettingArtistSongsByAlbumIfAlbumIsNotFound() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<ErrorDto> response = apiTemplate.getRestClient().get()
                .uri("/api/library/artistSongs/byAlbum/1000")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(ErrorDto.class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.NOT_FOUND);
        assertThat(response.getBody()).satisfies(error -> {
            assertThat(error.getCode()).isSameAs(Code.NOT_FOUND);
            assertThat(error.getArguments().get(0)).isEqualTo("Album");
            assertThat(error.getArguments().get(1)).isEqualTo("1000");
        });
    }

    @Test
    public void shouldGetGenres() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<GenreDto[]> response = apiTemplate.getRestClient().get()
                .uri("/api/library/genres")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(GenreDto[].class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(response.getBody()).satisfies(genres -> {
            assertThat(genres).hasSize(2);
            checkGenreDto(genres[0], genre1);
            checkGenreDto(genres[1], genre2);
        });
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void shouldReturnArtistDiscoveryDetailsInSearchWhenEnabled(boolean discoveryEnabled) {
        if (discoveryEnabled) {
            enableLlm();
        }
        ExternalImage avatar = externalImageRepository.save(externalImage());
        artistDiscoveryRepository.save(new ArtistDiscovery().setArtist(artist1).setSpotifyArtistId("spotify-artist")
                .setCountryCode("DE").setAvatarExternalImage(avatar));
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<String> response = apiTemplate.getRestClient().get()
                .uri("/api/library/search?query=foo")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        JsonNode artists = JsonConverter.fromJson(requireNonNull(response.getBody()), JsonNode.class).path("artists");
        assertThat(artists.size()).isEqualTo(2);
        JsonNode first = artists.get(0);
        assertThat(first.path("artist").path("id").asString()).isEqualTo(artist1.getId());
        assertThat(first.has("discoveryData")).isEqualTo(discoveryEnabled);
        assertThat(artists.get(1).has("discoveryData")).isEqualTo(discoveryEnabled);
        if (discoveryEnabled) {
            JsonNode discoveryData = first.path("discoveryData");
            assertThat(discoveryData.path("countryCode").asString()).isEqualTo("DE");
            assertThat(discoveryData.path("spotifyArtistId").asString()).isEqualTo("spotify-artist");
            assertThat(discoveryData.path("avatarExternalImageId").asString()).isEqualTo(avatar.getId());
        }
    }

    @Test
    public void shouldSearch() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<SearchResultDto> response = apiTemplate.getRestClient().get()
                .uri("/api/library/search?query=foo")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(SearchResultDto.class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(response.getBody()).satisfies(searchResult -> {
            assertThat(searchResult.getGenres()).satisfies(genres -> {
                assertThat(genres).hasSize(2);
                checkGenreDto(genres.get(0), genre1);
                checkGenreDto(genres.get(1), genre2);
            });
            assertThat(searchResult.getArtists()).satisfies(artists -> {
                assertThat(artists).hasSize(2);
                checkArtistDto(artists.get(0).getArtist(), artist1);
                checkArtistDto(artists.get(1).getArtist(), artist2);
                assertThat(artists).allSatisfy(artist -> assertThat(artist.getDiscoveryData()).isNull());
            });
            assertThat(searchResult.getAlbumDetails()).satisfies(albums -> {
                assertThat(albums).hasSize(3);
                assertThat(albums.get(0)).satisfies(album -> {
                    checkArtistDto(album.getArtist(), artist1);
                    checkAlbumDto(album.getAlbum(), album1_1);
                });
                assertThat(albums.get(1)).satisfies(album -> {
                    checkArtistDto(album.getArtist(), artist1);
                    checkAlbumDto(album.getAlbum(), album1_2);
                });
                assertThat(albums.get(2)).satisfies(album -> {
                    checkArtistDto(album.getArtist(), artist2);
                    checkAlbumDto(album.getAlbum(), album2_1);
                });
            });
            assertThat(searchResult.getSongDetails()).satisfies(songs -> {
                assertThat(songs).hasSize(4);
                assertThat(songs.get(0)).satisfies(song -> {
                    checkSongDto(song.getSong(), song1_1_1);
                    checkGenreDto(song.getGenre(), genre1);
                    checkAlbumDto(song.getAlbumDetails().getAlbum(), album1_1);
                    checkArtistDto(song.getAlbumDetails().getArtist(), artist1);
                });
                assertThat(songs.get(1)).satisfies(song -> {
                    checkSongDto(song.getSong(), song1_1_2);
                    checkGenreDto(song.getGenre(), genre1);
                    checkAlbumDto(song.getAlbumDetails().getAlbum(), album1_1);
                    checkArtistDto(song.getAlbumDetails().getArtist(), artist1);
                });
                assertThat(songs.get(2)).satisfies(song -> {
                    checkSongDto(song.getSong(), song1_2_1);
                    checkGenreDto(song.getGenre(), genre1);
                    checkAlbumDto(song.getAlbumDetails().getAlbum(), album1_2);
                    checkArtistDto(song.getAlbumDetails().getArtist(), artist1);
                });
                assertThat(songs.get(3)).satisfies(song -> {
                    checkSongDto(song.getSong(), song2_1_1);
                    checkGenreDto(song.getGenre(), genre2);
                    checkAlbumDto(song.getAlbumDetails().getAlbum(), album2_1);
                    checkArtistDto(song.getAlbumDetails().getArtist(), artist2);
                });
            });
        });
    }

    @Test
    public void shouldGetRandomSongs() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        RandomSongsRequestDto request = new RandomSongsRequestDto()
                .setCount(3);
        ResponseEntity<SongDetailsDto[]> response = apiTemplate.getRestClient().post()
                .uri("/api/library/fetchRandomSongs")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .body(request)
                .retrieve()
                .toEntity(SongDetailsDto[].class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(response.getBody()).satisfies(songs ->
                assertThat(songs).hasSize(3));
    }

    @Test
    public void shouldNotGetTooManyRandomSongs() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        RandomSongsRequestDto request = new RandomSongsRequestDto()
                .setCount(1000);
        ResponseEntity<ErrorDto> response = apiTemplate.getRestClient().post()
                .uri("/api/library/fetchRandomSongs")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .body(request)
                .retrieve()
                .toEntity(ErrorDto.class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.BAD_REQUEST);
    }

    @Test
    public void shouldGetGenreRandomSongs() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        RandomSongsRequestDto request = new RandomSongsRequestDto()
                .setCount(3)
                .setGenreIds(List.of(genre1.getId()));
        ResponseEntity<SongDetailsDto[]> response = apiTemplate.getRestClient().post()
                .uri("/api/library/fetchRandomSongs")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .body(request)
                .retrieve()
                .toEntity(SongDetailsDto[].class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(response.getBody()).satisfies(songs ->
                assertThat(songs).hasSize(3));
    }

    @Test
    public void shouldNotGetTooManyGenreRandomSongs() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        RandomSongsRequestDto request = new RandomSongsRequestDto()
                .setCount(1000)
                .setGenreIds(List.of(genre1.getId()));
        ResponseEntity<ErrorDto> response = apiTemplate.getRestClient().post()
                .uri("/api/library/fetchRandomSongs")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .body(request)
                .retrieve()
                .toEntity(ErrorDto.class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.BAD_REQUEST);
    }

    @Test
    public void shouldGetScanStatistics() throws ConcurrentLibraryJobException {

        ScanJob scanJob = scanJobService.startScanJob();
        await().until(() -> scanJobService.getById(scanJob.getId()).orElseThrow().getStatus() == ScanJob.Status.COMPLETE);
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<OptionalResponseDto<ScanStatisticsDto>> response = apiTemplate.getRestClient().get()
                .uri("/api/library/scanStatistics")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(new ParameterizedTypeReference<>() {});

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(response.getBody()).satisfies(optionalResponse -> {
            assertThat(optionalResponse.isPresent()).isTrue();
            assertThat(optionalResponse.getValue()).satisfies(scanStatistics -> {
                assertThat(scanStatistics.getDate()).isNotNull();
                assertThat(scanStatistics.getDuration()).isEqualTo(0);
                assertThat(scanStatistics.getSongSize()).isEqualTo(0);
                assertThat(scanStatistics.getArtworkSize()).isEqualTo(0);
                assertThat(scanStatistics.getGenreCount()).isEqualTo(0);
                assertThat(scanStatistics.getArtistCount()).isEqualTo(0);
                assertThat(scanStatistics.getAlbumCount()).isEqualTo(0);
                assertThat(scanStatistics.getSongCount()).isEqualTo(0);
                assertThat(scanStatistics.getArtworkCount()).isEqualTo(0);
            });
        });
    }

    @Test
    public void shouldFailGettingScanStatisticsIfNotScannedYet() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<OptionalResponseDto<ScanStatisticsDto>> response = apiTemplate.getRestClient().get()
                .uri("/api/library/scanStatistics")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toEntity(new ParameterizedTypeReference<>() {});

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(response.getBody()).satisfies(optionalResponse -> {
            assertThat(optionalResponse.isPresent()).isFalse();
            assertThat(optionalResponse.getValue()).isNull();
        });
    }

    private void checkGenreDto(GenreDto dto, Genre genre) {
        assertThat(dto.getId()).isEqualTo(genre.getId());
        assertThat(dto.getCreationDate()).isEqualTo(genre.getCreationDate());
        assertThat(dto.getUpdateDate()).isEqualTo(genre.getUpdateDate());
        assertThat(dto.getName()).isEqualTo(genre.getName());
        assertThat(dto.getArtworkId()).isEqualTo(requireNonNull(genre.getArtwork()).getId());
    }

    private void checkArtistDto(ArtistDto dto, Artist artist) {
        assertThat(dto.getId()).isEqualTo(artist.getId());
        assertThat(dto.getCreationDate()).isEqualTo(artist.getCreationDate());
        assertThat(dto.getUpdateDate()).isEqualTo(artist.getUpdateDate());
        assertThat(dto.getName()).isEqualTo(artist.getName());
        assertThat(dto.getArtworkId()).isEqualTo(requireNonNull(artist.getArtwork()).getId());
    }

    @SuppressWarnings("ConstantConditions")
    private void checkAlbumDto(AlbumDto dto, Album album) {
        assertThat(dto.getId()).isEqualTo(album.getId());
        assertThat(dto.getCreationDate()).isEqualTo(album.getCreationDate());
        assertThat(dto.getUpdateDate()).isEqualTo(album.getUpdateDate());
        assertThat(dto.getName()).isEqualTo(album.getName());
        assertThat(dto.getYear()).isEqualTo(album.getYear());
        assertThat(dto.getArtworkId()).isEqualTo(album.getArtwork().getId());
        assertThat(dto.getArtistId()).isEqualTo(album.getArtist().getId());
    }

    private void checkSongDto(SongDto dto, Song song) {
        assertThat(dto.getId()).isEqualTo(song.getId());
        assertThat(dto.getCreationDate()).isEqualTo(song.getCreationDate());
        assertThat(dto.getUpdateDate()).isEqualTo(song.getUpdateDate());
        assertThat(dto.getMimeType()).isEqualTo(song.getFileType().getMimeType());
        assertThat(dto.getFileExtension()).isEqualTo(song.getFileType().getFileExtension());
        assertThat(dto.getSize()).isEqualTo(song.getSize());
        assertThat(dto.getDuration()).isEqualTo(song.getDuration());
        assertThat(dto.getBitRate()).isEqualTo(song.getBitRate());
        assertThat(dto.getBitRateVariable()).isEqualTo(song.getBitRateVariable());
        assertThat(dto.getDiscNumber()).isEqualTo(1);
        assertThat(dto.getTrackNumber()).isEqualTo(song.getTrackNumber());
        assertThat(dto.getName()).isEqualTo(song.getName());
        assertThat(dto.getArtistName()).isEqualTo("bar");
        assertThat(dto.getGenreName()).isEqualTo(song.getGenreName());
        assertThat(dto.getAlbumId()).isEqualTo(song.getAlbum().getId());
        assertThat(dto.getGenreId()).isEqualTo(song.getGenre().getId());
    }
}
