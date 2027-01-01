package net.dorokhov.pony2.core.library.repository;

import net.dorokhov.pony2.api.library.domain.ExternalImage;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface ExternalImageRepository extends JpaRepository<ExternalImage, String> {

    @Query("""
            SELECT d.avatarExternalImage.id FROM ArtistDiscovery d WHERE d.avatarExternalImage IS NOT NULL
            UNION SELECT d.bioExternalImage.id FROM ArtistDiscovery d WHERE d.bioExternalImage IS NOT NULL
            """)
    List<String> findReferencedIds();
}
