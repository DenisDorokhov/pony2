package net.dorokhov.pony2.core.library.service.scan;

import net.dorokhov.pony2.api.library.domain.Album;
import net.dorokhov.pony2.api.library.domain.Artist;
import net.dorokhov.pony2.api.library.domain.ArtistGenre;
import net.dorokhov.pony2.api.library.domain.Artwork;
import net.dorokhov.pony2.api.library.domain.Genre;
import net.dorokhov.pony2.core.library.repository.*;
import net.dorokhov.pony2.core.library.service.artwork.ArtworkStorage;
import net.dorokhov.pony2.core.library.service.image.ExternalImageStorage;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.stream.Stream;

import static net.dorokhov.pony2.test.ArtworkFixtures.artwork;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
public class LibraryCleanerTest {

    private LibraryCleaner libraryCleaner;

    @Mock
    private SongRepository songRepository;
    @Mock
    private AlbumRepository albumRepository;
    @Mock
    private ArtistRepository artistRepository;
    @Mock
    private GenreRepository genreRepository;
    @Mock
    private ArtistGenreRepository artistGenreRepository;
    @Mock
    private ArtistDiscoveryRepository artistDiscoveryRepository;
    @Mock
    private AlbumDiscoveryRepository albumDiscoveryRepository;
    @Mock
    private DiscoveryTaskRepository discoveryTaskRepository;
    @Mock
    private DiscoveryJobRepository discoveryJobRepository;
    @Mock
    private ArtworkStorage artworkStorage;
    @Mock
    private ExternalImageStorage externalImageStorage;

    @BeforeEach
    public void setUp() {
        libraryCleaner = new LibraryCleaner(
                songRepository,
                albumRepository,
                artistRepository,
                genreRepository,
                artistGenreRepository,
                artistDiscoveryRepository,
                albumDiscoveryRepository,
                discoveryTaskRepository,
                discoveryJobRepository,
                artworkStorage,
                externalImageStorage
        );
    }

    @Test
    public void shouldDeleteArtistIfUnused() {

        Artist artist1 = new Artist().setId("1");
        Artist artist2 = new Artist().setId("2");

        when(albumRepository.countByArtistId("1")).thenReturn(0L);
        when(albumRepository.countByArtistId("2")).thenReturn(1L);

        assertThat(libraryCleaner.deleteArtistIfUnused(artist1)).isTrue();
        verify(artistDiscoveryRepository).deleteByArtistId("1");
        verify(artistGenreRepository).deleteByArtistId("1");
        verify(artistRepository).deleteById("1");

        assertThat(libraryCleaner.deleteArtistIfUnused(artist2)).isFalse();
        verify(artistDiscoveryRepository, never()).deleteByArtistId("2");
        verify(artistGenreRepository, never()).deleteByArtistId("2");
        verify(artistRepository, never()).deleteById("2");
    }

    @Test
    public void shouldDeleteAlbumIfUnused() {

        Artist artist = new Artist();

        Album album1 = new Album().setId("1").setArtist(artist);
        Album album2 = new Album().setId("2").setArtist(artist);

        when(songRepository.countByAlbumId("1")).thenReturn(0L);
        when(songRepository.countByAlbumId("2")).thenReturn(1L);

        assertThat(libraryCleaner.deleteAlbumIfUnused(album1)).isTrue();
        verify(albumDiscoveryRepository).deleteByAlbumId("1");
        verify(albumRepository).deleteById("1");

        assertThat(libraryCleaner.deleteAlbumIfUnused(album2)).isFalse();
        verify(albumDiscoveryRepository, never()).deleteByAlbumId("2");
        verify(albumRepository, never()).deleteById("2");
    }

    @Test
    public void shouldDeleteGenreIfUnused() {

        Genre genre1 = new Genre().setId("1");
        Genre genre2 = new Genre().setId("2");
        Artist artist = new Artist();
        ArtistGenre artistGenre = new ArtistGenre().setArtist(artist).setGenre(genre1);
        artist.getGenres().add(artistGenre);

        when(songRepository.countByGenreId("1")).thenReturn(0L);
        when(songRepository.countByGenreId("2")).thenReturn(1L);
        when(artistGenreRepository.findByGenreId("1")).thenReturn(List.of(artistGenre));

        assertThat(libraryCleaner.deleteGenreIfUnused(genre1)).isTrue();
        assertThat(artist.getGenres()).isEmpty();
        verify(artistGenreRepository).deleteAll(List.of(artistGenre));
        verify(genreRepository).deleteById("1");

        assertThat(libraryCleaner.deleteGenreIfUnused(genre2)).isFalse();
        verify(artistGenreRepository, never()).findByGenreId("2");
        verify(genreRepository, never()).deleteById("2");
    }

    @Test
    public void shouldDeleteArtworkIfUnused() {

        Artwork artwork1 = artwork().setId("1");
        Artwork artwork2 = artwork().setId("2");

        when(songRepository.countByArtworkId("1")).thenReturn(0L);
        when(songRepository.countByArtworkId("2")).thenReturn(1L);

        when(albumRepository.streamByArtworkId("1")).thenReturn(Stream.of(
                new Album().setArtwork(artwork1)
        ));
        when(artistRepository.streamByArtworkId("1")).thenReturn(Stream.of(
                new Artist().setArtwork(artwork1)
        ));
        when(genreRepository.streamByArtworkId("1")).thenReturn(Stream.of(
                new Genre().setArtwork(artwork1)
        ));

        assertThat(libraryCleaner.deleteArtworkIfUnused(artwork1)).isTrue();

        ArgumentCaptor<Album> albumCaptor = ArgumentCaptor.forClass(Album.class);
        ArgumentCaptor<Artist> artistCaptor = ArgumentCaptor.forClass(Artist.class);
        ArgumentCaptor<Genre> genreCaptor = ArgumentCaptor.forClass(Genre.class);
        verify(albumRepository).save(albumCaptor.capture());
        verify(artistRepository).save(artistCaptor.capture());
        verify(genreRepository).save(genreCaptor.capture());
        verify(artworkStorage).delete("1");
        assertThat(albumCaptor.getValue().getArtwork()).isNull();
        assertThat(artistCaptor.getValue().getArtwork()).isNull();
        assertThat(genreCaptor.getValue().getArtwork()).isNull();

        clearInvocations(albumRepository, artistRepository, genreRepository, artworkStorage);

        assertThat(libraryCleaner.deleteArtworkIfUnused(artwork2)).isFalse();
        verify(albumRepository, never()).save(any());
        verify(artistRepository, never()).save(any());
        verify(genreRepository, never()).save(any());
        verify(artworkStorage, never()).delete("2");
    }
}
