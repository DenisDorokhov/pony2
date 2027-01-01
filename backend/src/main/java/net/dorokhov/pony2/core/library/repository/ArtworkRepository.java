package net.dorokhov.pony2.core.library.repository;

import net.dorokhov.pony2.api.library.domain.Artwork;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.time.LocalDateTime;
import java.util.List;

public interface ArtworkRepository extends JpaRepository<Artwork, String> {

    @Query("""
            SELECT s.artwork.id FROM Song s WHERE s.artwork IS NOT NULL
            UNION SELECT a.artwork.id FROM Album a WHERE a.artwork IS NOT NULL
            UNION SELECT r.artwork.id FROM Artist r WHERE r.artwork IS NOT NULL
            UNION SELECT g.artwork.id FROM Genre g WHERE g.artwork IS NOT NULL
            """)
    List<String> findReferencedIds();

    long countByDateGreaterThan(LocalDateTime date);

    @Query("SELECT COALESCE(SUM(f.largeImageSize), 0) FROM Artwork f")
    long sumLargeImageSize();

    @Query("SELECT COALESCE(SUM(f.smallImageSize), 0) FROM Artwork f")
    long sumSmallImageSize();

    Artwork findByChecksumAndSourceUriScheme(String checksum, String sourceUriScheme);

    Page<ArtworkFile> findFilesBy(Pageable pageable);

    record ArtworkFile(
            String id,
            LocalDateTime date,
            String sourceUri,
            String sourceUriScheme
    ) {
    }
}
