package net.dorokhov.pony2.web.controller;

import net.dorokhov.pony2.ApiTemplate;
import net.dorokhov.pony2.InstallingIntegrationTest;
import net.dorokhov.pony2.api.library.domain.*;
import net.dorokhov.pony2.core.library.repository.AlbumRepository;
import net.dorokhov.pony2.core.library.repository.ArtistRepository;
import net.dorokhov.pony2.core.library.repository.ExternalImageRepository;
import net.dorokhov.pony2.core.library.repository.GenreRepository;
import net.dorokhov.pony2.core.library.repository.SongRepository;
import net.dorokhov.pony2.core.library.service.artwork.ArtworkStorage;
import net.dorokhov.pony2.core.library.service.artwork.command.FileArtworkStorageCommand;
import net.dorokhov.pony2.core.library.service.file.FileTypeResolver;
import net.dorokhov.pony2.test.SongFixtures;
import net.dorokhov.pony2.web.dto.AuthenticationDto;
import net.dorokhov.pony2.web.service.FileDistributor;
import net.dorokhov.pony2.web.service.FileFacade;
import net.dorokhov.pony2.web.service.exception.ObjectNotFoundException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.util.Arrays;

import static java.util.Objects.requireNonNull;
import static net.dorokhov.pony2.test.ExternalImageFixtures.saveExternalImage;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

public class FileControllerTest extends InstallingIntegrationTest {

    private static final Resource AUDIO_RESOURCE = new ClassPathResource("empty.mp3");
    private static final Resource IMAGE_RESOURCE = new ClassPathResource("image.png");

    @Autowired
    private ApiTemplate apiTemplate;
    @Autowired
    private ExternalImageRepository externalImageRepository;
    @Value("${pony.externalImage.path}")
    private File externalImageFolder;
    
    @Autowired
    private ArtworkStorage artworkStorage;
    @Autowired
    private GenreRepository genreRepository;
    @Autowired
    private ArtistRepository artistRepository;
    @Autowired
    private AlbumRepository albumRepository;
    @Autowired
    private SongRepository songRepository;
    @Autowired
    private FileTypeResolver fileTypeResolver;
    
    private Album album;
    private Song song;
    private ArtworkFiles artworkFiles;
    private File songFile;

    @BeforeEach
    public void setUp() throws Exception {
        artworkFiles = artworkStorage.getOrSave(new FileArtworkStorageCommand(IMAGE_RESOURCE.getURI(), IMAGE_RESOURCE.getFile()));
        Genre genre = genreRepository.save(new Genre());
        Artist artist = artistRepository.save(new Artist());
        album = albumRepository.save(new Album()
                .setArtist(artist)
                .setArtwork(artworkFiles.getArtwork()));
        songFile = Files.createFile(tempFolder.resolve(requireNonNull(AUDIO_RESOURCE.getFilename()))).toFile();
        try (FileOutputStream fileOutputStream = new FileOutputStream(songFile)) {
            Files.copy(AUDIO_RESOURCE.getFile().toPath(), fileOutputStream);
        }
        song = songRepository.save(SongFixtures.song()
                .setGenre(genre)
                .setAlbum(album)
                .setFileType(FileType.of("audio/mpeg", "mp3"))
                .setPath(songFile.getAbsolutePath())
                .setArtwork(artworkFiles.getArtwork()));
    }

    @Test
    public void shouldServeAudio() throws IOException {

        byte[] expectedContents = Files.readAllBytes(songFile.toPath());
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<byte[]> response = apiTemplate.getRestClient().get()
                .uri("/api/file/audio/{id}", song.getId())
                .header("Cookie", "pony2.staticToken=" + authentication.getStaticToken())
                .retrieve()
                .toEntity(byte[].class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(response.getBody()).isEqualTo(expectedContents);
    }

    @Test
    void shouldServeOriginalExternalImageAndReturnNotFoundForMissingFile() throws IOException {
        ExternalImageFile externalImageFile = saveExternalImage(externalImageRepository, externalImageFolder, "image.png");
        String externalImageId = externalImageFile.getExternalImage().getId();
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<byte[]> response = apiTemplate.getRestClient().get()
                .uri("/api/file/externalImage/{externalImageId}", externalImageId)
                .header("Cookie", "pony2.staticToken=" + authentication.getStaticToken())
                .retrieve()
                .toEntity(byte[].class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).isEqualTo(Files.readAllBytes(IMAGE_RESOURCE.getFile().toPath()));
        assertThat(response.getHeaders().getContentType().toString()).isEqualTo("image/png");

        Files.delete(externalImageFile.getFile().toPath());
        assertThat(apiTemplate.getRestClient().get()
                .uri("/api/file/externalImage/{externalImageId}", externalImageId)
                .header("Cookie", "pony2.staticToken=" + authentication.getStaticToken())
                .retrieve()
                .toEntity(byte[].class)
                .getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(apiTemplate.getRestClient().get()
                .uri("/api/file/externalImage/{externalImageId}", "missing")
                .header("Cookie", "pony2.staticToken=" + authentication.getStaticToken())
                .retrieve()
                .toEntity(byte[].class)
                .getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test
    public void shouldServeByteRangeAudio() throws IOException {

        byte[] contents = Files.readAllBytes(songFile.toPath());
        byte[] expectedContents = Arrays.copyOfRange(contents, 1024, 2048);
        HttpHeaders httpHeaders = new HttpHeaders();
        httpHeaders.add("Range", "bytes=1024-2047");
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<byte[]> response = apiTemplate.getRestClient().get()
                .uri("/api/file/audio/{id}", song.getId())
                .headers(headers -> headers.addAll(httpHeaders))
                .header("Cookie", "pony2.staticToken=" + authentication.getStaticToken())
                .retrieve()
                .toEntity(byte[].class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.PARTIAL_CONTENT);
        assertThat(response.getBody()).isEqualTo(expectedContents);
    }

    @Test
    public void shouldReportNotFoundAudioForNotFoundSong() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<Void> response = apiTemplate.getRestClient().get()
                .uri("/api/file/audio/1000")
                .header("Cookie", "pony2.staticToken=" + authentication.getStaticToken())
                .retrieve()
                .toBodilessEntity();

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.NOT_FOUND);
    }

    @Test
    public void shouldReportNotFoundAudioForNotFoundSongFile() {

        assertThat(songFile.delete()).isTrue();

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<Void> response = apiTemplate.getRestClient().get()
                .uri("/api/file/audio/{id}", song.getId())
                .header("Cookie", "pony2.staticToken=" + authentication.getStaticToken())
                .retrieve()
                .toBodilessEntity();

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.NOT_FOUND);
    }

    @Test
    public void shouldServeLargeArtwork() throws IOException {

        byte[] expectedContents = Files.readAllBytes(artworkFiles.getLargeFile().toPath());
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<byte[]> response = apiTemplate.getRestClient().get()
                .uri("/api/file/artwork/large/{artworkId}", artworkFiles.getArtwork().getId())
                .header("Cookie", "pony2.staticToken=" + authentication.getStaticToken())
                .retrieve()
                .toEntity(byte[].class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(response.getBody()).isEqualTo(expectedContents);
    }

    @Test
    public void shouldReportNotFoundLargeArtwork() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<Void> response = apiTemplate.getRestClient().get()
                .uri("/api/file/artwork/large/1000")
                .header("Cookie", "pony2.staticToken=" + authentication.getStaticToken())
                .retrieve()
                .toBodilessEntity();

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.NOT_FOUND);
    }

    @Test
    public void shouldServeSmallArtwork() throws IOException {

        byte[] expectedContents = Files.readAllBytes(artworkFiles.getSmallFile().toPath());
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<byte[]> response = apiTemplate.getRestClient().get()
                .uri("/api/file/artwork/small/{artworkId}", artworkFiles.getArtwork().getId())
                .header("Cookie", "pony2.staticToken=" + authentication.getStaticToken())
                .retrieve()
                .toEntity(byte[].class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(response.getBody()).isEqualTo(expectedContents);
    }

    @Test
    public void shouldReportNotFoundSmallArtwork() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<Void> response = apiTemplate.getRestClient().get()
                .uri("/api/file/artwork/small/1000")
                .header("Cookie", "pony2.staticToken=" + authentication.getStaticToken())
                .retrieve()
                .toBodilessEntity();

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.NOT_FOUND);
    }

    @Test
    public void shouldExportSong() throws IOException {

        byte[] expectedContents = Files.readAllBytes(songFile.toPath());
        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<byte[]> response = apiTemplate.getRestClient().get()
                .uri("/api/file/export/song/{songId}", song.getId())
                .header("Cookie", "pony2.staticToken=" + authentication.getStaticToken())
                .retrieve()
                .toEntity(byte[].class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(response.getHeaders().get("Content-Disposition")).isNotNull();
        assertThat(response.getHeaders().getFirst("Content-Type")).isEqualTo("audio/mpeg");
        assertThat(response.getBody()).isEqualTo(expectedContents);
    }

    @Test
    public void shouldReportNotFoundExportingSongForNotFoundSong() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<Void> response = apiTemplate.getRestClient().get()
                .uri("/api/file/export/song/1000")
                .header("Cookie", "pony2.staticToken=" + authentication.getStaticToken())
                .retrieve()
                .toEntity(Void.class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.NOT_FOUND);
    }

    @Test
    public void shouldReportNotFoundExportingSongForNotFoundSongFile() {
        
        assertThat(songFile.delete()).isTrue();

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<Void> response = apiTemplate.getRestClient().get()
                .uri("/api/file/export/song/{songId}", song.getId())
                .header("Cookie", "pony2.staticToken=" + authentication.getStaticToken())
                .retrieve()
                .toEntity(Void.class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.NOT_FOUND);
    }

    @Test
    public void shouldExportAlbum() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<byte[]> response = apiTemplate.getRestClient().get()
                .uri("/api/file/export/album/{albumId}", album.getId())
                .header("Cookie", "pony2.staticToken=" + authentication.getStaticToken())
                .retrieve()
                .toEntity(byte[].class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(response.getHeaders().get("Content-Disposition")).isNotNull();
        assertThat(response.getHeaders().getFirst("Content-Type")).isEqualTo("application/zip");
        assertThat(fileTypeResolver.resolve(response.getBody()).getMimeType()).isEqualTo("application/zip");

        ResponseEntity<Void> headResponse = apiTemplate.getRestClient().head()
                .uri("/api/file/export/album/{albumId}", album.getId())
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + authentication.getAccessToken())
                .retrieve()
                .toBodilessEntity();

        assertThat(headResponse.getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(headResponse.getHeaders().getFirst(HttpHeaders.CONTENT_DISPOSITION))
                .isEqualTo(response.getHeaders().getFirst(HttpHeaders.CONTENT_DISPOSITION));
        assertThat(headResponse.getHeaders().getContentType()).isEqualTo(response.getHeaders().getContentType());
    }

    @Test
    public void shouldSkipWritingAlbumForHeadRequest() throws ObjectNotFoundException {

        FileFacade fileFacade = mock(FileFacade.class);
        when(fileFacade.exportAlbum(album.getId())).thenReturn(new ExportBundle("album.zip", "application/zip", outputStream -> {
            throw new AssertionError("HEAD must not write the album archive.");
        }));
        FileController controller = new FileController(fileFacade, mock(FileDistributor.class));
        MockHttpServletRequest request = new MockHttpServletRequest("HEAD", "/api/file/export/album/" + album.getId());
        MockHttpServletResponse response = new MockHttpServletResponse();

        assertThat(controller.exportAlbum(album.getId(), request, response).getStatusCode()).isSameAs(HttpStatus.OK);
        assertThat(response.getHeader("Content-Disposition")).isEqualTo("attachment; filename=\"album.zip\"");
        assertThat(response.getContentType()).isEqualTo("application/zip");
    }

    @Test
    public void shouldReportNotFoundExportingAlbum() {

        AuthenticationDto authentication = apiTemplate.authenticateAdmin();

        ResponseEntity<Void> response = apiTemplate.getRestClient().get()
                .uri("/api/file/export/album/1000")
                .header("Cookie", "pony2.staticToken=" + authentication.getStaticToken())
                .retrieve()
                .toEntity(Void.class);

        assertThat(response.getStatusCode()).isSameAs(HttpStatus.NOT_FOUND);
    }
}
