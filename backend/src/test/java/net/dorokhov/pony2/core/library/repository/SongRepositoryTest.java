package net.dorokhov.pony2.core.library.repository;

import net.dorokhov.pony2.IntegrationTest;
import net.dorokhov.pony2.api.library.domain.*;
import org.hibernate.Hibernate;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import static org.assertj.core.api.AssertionsForClassTypes.assertThat;

public class SongRepositoryTest extends IntegrationTest {
    
    @Autowired
    private GenreRepository genreRepository;
    @Autowired
    private ArtistRepository artistRepository;
    @Autowired
    private AlbumRepository albumRepository;
    @Autowired
    private SongRepository songRepository;

    @Test
    public void shouldSave() {

        Song song = saveSong();

        assertThat(songRepository.findById(song.getId())).isNotEmpty();
    }

    private Song saveSong() {
        Genre genre = genreRepository.save(new Genre());
        Artist artist = artistRepository.save(new Artist());
        Album album = albumRepository.save(new Album()
                .setArtist(artist));

        return songRepository.save(new Song()
                .setAlbum(album)
                .setGenre(genre)
                .setName("Song")
                .setDiscNumber(2)
                .setTrackNumber(3)
                .setFileType(FileType.of("text/plain", "txt"))
                .setDuration(100L)
                .setSize(10L)
                .setBitRate(256L)
                .setBitRateVariable(false)
                .setPath("/dev/null"));
    }

    @Test
    public void shouldCompareSongToProxy() {

        Song song = saveSong();

        getTransactionTemplate().executeWithoutResult(status -> {
            Song proxy = songRepository.getReferenceById(song.getId());

            assertThat(Hibernate.isInitialized(proxy)).isFalse();
            assertThat(song.compareTo(proxy)).isZero();
        });
    }
}
