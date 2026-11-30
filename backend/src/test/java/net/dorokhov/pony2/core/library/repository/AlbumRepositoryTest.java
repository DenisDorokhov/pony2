package net.dorokhov.pony2.core.library.repository;

import net.dorokhov.pony2.IntegrationTest;
import net.dorokhov.pony2.api.library.domain.Album;
import net.dorokhov.pony2.api.library.domain.Artist;
import org.hibernate.Hibernate;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import static org.assertj.core.api.AssertionsForClassTypes.assertThat;

public class AlbumRepositoryTest extends IntegrationTest {
    
    @Autowired
    private ArtistRepository artistRepository;
    @Autowired
    private AlbumRepository albumRepository;

    @Test
    public void shouldSave() {

        Artist artist = artistRepository.save(new Artist());
        Album album = albumRepository.save(new Album()
                .setArtist(artist));

        assertThat(albumRepository.findById(album.getId())).isNotEmpty();
    }

    @Test
    public void shouldCompareAlbumToProxy() {

        Artist artist = artistRepository.save(new Artist().setName("Artist"));
        Album album = albumRepository.save(new Album()
                .setArtist(artist)
                .setYear(2001)
                .setName("Album"));

        getTransactionTemplate().executeWithoutResult(status -> {
            Album proxy = albumRepository.getReferenceById(album.getId());

            assertThat(Hibernate.isInitialized(proxy)).isFalse();
            assertThat(album.compareTo(proxy)).isZero();
        });
    }
}
