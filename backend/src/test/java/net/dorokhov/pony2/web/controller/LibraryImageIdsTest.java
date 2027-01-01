package net.dorokhov.pony2.web.controller;

import net.dorokhov.pony2.ApiTemplate;
import net.dorokhov.pony2.BlockingScanJobServiceObserver;
import net.dorokhov.pony2.InstallingIntegrationTest;
import net.dorokhov.pony2.api.library.domain.*;
import net.dorokhov.pony2.api.library.service.ScanJobService;
import net.dorokhov.pony2.api.library.service.exception.ConcurrentLibraryJobException;
import net.dorokhov.pony2.api.user.domain.User;
import net.dorokhov.pony2.api.user.service.UserService;
import net.dorokhov.pony2.api.user.service.command.UserCreationCommand;
import net.dorokhov.pony2.api.user.service.exception.DuplicateEmailException;
import net.dorokhov.pony2.core.library.repository.*;
import net.dorokhov.pony2.web.dto.AuthenticationDto;
import net.dorokhov.pony2.web.dto.ImageIdsDto;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

import java.util.List;
import java.util.Set;

import static java.util.Objects.requireNonNull;
import static net.dorokhov.pony2.test.ArtworkFixtures.artwork;
import static net.dorokhov.pony2.test.ExternalImageFixtures.externalImage;
import static net.dorokhov.pony2.test.SongFixtures.song;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

class LibraryImageIdsTest extends InstallingIntegrationTest {

    @Autowired
    private ApiTemplate apiTemplate;
    @Autowired
    private ArtworkRepository artworkRepository;
    @Autowired
    private ArtistRepository artistRepository;
    @Autowired
    private AlbumRepository albumRepository;
    @Autowired
    private GenreRepository genreRepository;
    @Autowired
    private SongRepository songRepository;
    @Autowired
    private ExternalImageRepository externalImageRepository;
    @Autowired
    private ArtistDiscoveryRepository artistDiscoveryRepository;

    @Test
    void requiresAuthentication() {
        ResponseEntity<Void> response = apiTemplate.getRestClient().get()
                .uri("/api/library/imageIds").retrieve().toBodilessEntity();

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void returnsBothArraysEvenForAnEmptyLibrary() {
        ResponseEntity<ImageIdsDto> response = getImageIds(apiTemplate.authenticateAdmin());

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getHeaders().getCacheControl()).contains("no-store");
        assertThat(response.getBody()).isEqualTo(new ImageIdsDto(List.of(), List.of()));
    }

    private ResponseEntity<ImageIdsDto> getImageIds(AuthenticationDto authentication) {
        return apiTemplate.getRestClient().get()
                .uri("/api/library/imageIds")
                .header("Authorization", "Bearer " + authentication.getAccessToken())
                .retrieve().toEntity(ImageIdsDto.class);
    }

    @Test
    void returnsOnlyReferencedImagesForAllUsers(@Autowired UserService userService) throws DuplicateEmailException {
        Artwork artistCover = saveArtwork("artist");
        Artwork albumCover = saveArtwork("album");
        Artwork genreCover = saveArtwork("genre");
        Artwork shared = saveArtwork("shared");
        saveArtwork("unused");
        Artist artist = artistRepository.save(new Artist().setName("artist").setArtwork(artistCover));
        Album album = albumRepository.save(new Album().setArtist(artist).setName("album").setArtwork(albumCover));
        Genre genre = genreRepository.save(new Genre().setName("genre").setArtwork(genreCover));
        Song first = songRepository.save(song().setPath("first").setAlbum(album).setGenre(genre).setArtwork(shared));
        Song second = songRepository.save(song().setPath("second").setAlbum(album).setGenre(genre).setArtwork(shared));
        ExternalImage avatar = externalImageRepository.save(externalImage());
        ExternalImage biography = externalImageRepository.save(externalImage());
        externalImageRepository.save(externalImage());
        artistDiscoveryRepository.save(new ArtistDiscovery().setArtist(artist)
                .setAvatarExternalImage(avatar).setBioExternalImage(biography));
        User user = userService.create(new UserCreationCommand().setName("User").setEmail("user@example.com")
                .setPassword("foobar").setRoles(Set.of(User.Role.USER)));
        AuthenticationDto admin = apiTemplate.authenticateAdmin();
        AuthenticationDto listener = apiTemplate.authenticate(user.getEmail(), "foobar");

        for (AuthenticationDto authentication : List.of(admin, listener)) {
            ImageIdsDto ids = requireNonNull(getImageIds(authentication).getBody());
            assertThat(ids.artworkIds()).containsExactlyInAnyOrder(
                    artistCover.getId(), albumCover.getId(), genreCover.getId(), shared.getId());
            assertThat(ids.externalImageIds()).containsExactlyInAnyOrder(avatar.getId(), biography.getId());
        }

        songRepository.save(first.setArtwork(null));
        assertThat(requireNonNull(getImageIds(admin).getBody()).artworkIds()).containsOnlyOnce(shared.getId());
        songRepository.save(second.setArtwork(null));
        assertThat(requireNonNull(getImageIds(admin).getBody()).artworkIds()).doesNotContain(shared.getId());
    }

    private Artwork saveArtwork(String name) {
        return artworkRepository.save(artwork().setId(null).setChecksum(name)
                .setLargeImagePath(name + "-large").setSmallImagePath(name + "-small"));
    }

    @ParameterizedTest
    @EnumSource(ScanType.class)
    void withholdsTheSnapshotUntilTheJobFinishes(ScanType type, @Autowired ScanJobService scanJobService)
            throws ConcurrentLibraryJobException {
        AuthenticationDto admin = apiTemplate.authenticateAdmin();
        BlockingScanJobServiceObserver observer = new BlockingScanJobServiceObserver();
        scanJobService.addObserver(observer);
        try {
            if (type == ScanType.FULL) {
                scanJobService.startScanJob();
            } else {
                scanJobService.startEditJob(List.of());
            }
            ResponseEntity<ImageIdsDto> response = getImageIds(admin);
            assertThat(response.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
            assertThat(response.getHeaders().getCacheControl()).contains("no-store");
            assertThat(response.getBody()).isNull();
        } finally {
            observer.unlock();
            scanJobService.removeObserver(observer);
            await().until(() -> scanJobService.getCurrentScanJobProgress().isEmpty());
        }
        assertThat(getImageIds(admin).getStatusCode()).isEqualTo(HttpStatus.OK);
    }
}
