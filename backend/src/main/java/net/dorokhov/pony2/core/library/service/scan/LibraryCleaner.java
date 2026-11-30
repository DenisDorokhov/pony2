package net.dorokhov.pony2.core.library.service.scan;

import net.dorokhov.pony2.api.library.domain.Album;
import net.dorokhov.pony2.api.library.domain.AlbumDiscovery;
import net.dorokhov.pony2.api.library.domain.Artist;
import net.dorokhov.pony2.api.library.domain.ArtistDiscovery;
import net.dorokhov.pony2.api.library.domain.ArtistGenre;
import net.dorokhov.pony2.api.library.domain.Artwork;
import net.dorokhov.pony2.api.library.domain.ExternalImage;
import net.dorokhov.pony2.api.library.domain.Genre;
import net.dorokhov.pony2.core.library.repository.*;
import net.dorokhov.pony2.core.library.service.artwork.ArtworkStorage;
import net.dorokhov.pony2.core.library.service.image.ExternalImageStorage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.stream.Stream;

@Component
public class LibraryCleaner {

    private final Logger logger = LoggerFactory.getLogger(getClass());

    private final SongRepository songRepository;
    private final AlbumRepository albumRepository;
    private final ArtistRepository artistRepository;
    private final GenreRepository genreRepository;
    private final ArtistGenreRepository artistGenreRepository;
    private final ArtistDiscoveryRepository artistDiscoveryRepository;
    private final AlbumDiscoveryRepository albumDiscoveryRepository;
    private final DiscoveryTaskRepository discoveryTaskRepository;
    private final DiscoveryJobRepository discoveryJobRepository;
    private final ArtworkStorage artworkStorage;
    private final ExternalImageStorage externalImageStorage;

    public LibraryCleaner(
            SongRepository songRepository,
            AlbumRepository albumRepository,
            ArtistRepository artistRepository,
            GenreRepository genreRepository,
            ArtistGenreRepository artistGenreRepository,
            ArtistDiscoveryRepository artistDiscoveryRepository,
            AlbumDiscoveryRepository albumDiscoveryRepository,
            DiscoveryTaskRepository discoveryTaskRepository,
            DiscoveryJobRepository discoveryJobRepository,
            ArtworkStorage artworkStorage,
            ExternalImageStorage externalImageStorage
    ) {
        this.songRepository = songRepository;
        this.albumRepository = albumRepository;
        this.artistRepository = artistRepository;
        this.genreRepository = genreRepository;
        this.artistGenreRepository = artistGenreRepository;
        this.artistDiscoveryRepository = artistDiscoveryRepository;
        this.albumDiscoveryRepository = albumDiscoveryRepository;
        this.discoveryTaskRepository = discoveryTaskRepository;
        this.discoveryJobRepository = discoveryJobRepository;
        this.artworkStorage = artworkStorage;
        this.externalImageStorage = externalImageStorage;
    }

    @Transactional
    public boolean deleteArtistIfUnused(Artist artist) {
        if (albumRepository.countByArtistId(artist.getId()) == 0) {
            ArtistDiscovery discovery = artistDiscoveryRepository.findByArtistId(artist.getId()).orElse(null);
            artistDiscoveryRepository.deleteByArtistId(artist.getId());
            artistGenreRepository.deleteByArtistId(artist.getId());
            discoveryTaskRepository.clearArtistByArtistId(artist.getId());
            discoveryJobRepository.clearArtistByArtistId(artist.getId());
            artistRepository.deleteById(artist.getId());
            if (discovery != null) {
                deleteDiscoveryExternalImages(discovery);
            }
            logger.debug("Deleting artist '{}'.", artist);
            return true;
        }
        return false;
    }

    private void deleteDiscoveryExternalImages(ArtistDiscovery discovery) {
        if (discovery.getBioExternalImage() != null) {
            externalImageStorage.delete(discovery.getBioExternalImage().getId());
        }
        if (discovery.getAvatarExternalImage() != null) {
            externalImageStorage.delete(discovery.getAvatarExternalImage().getId());
        }
    }

    @Transactional
    public void deleteArtistDiscovery(ArtistDiscovery discovery) {
        artistDiscoveryRepository.delete(discovery);
        deleteDiscoveryExternalImages(discovery);
    }

    @Transactional
    public void clearArtistDiscovery(ArtistDiscovery discovery) {
        ExternalImage bioImage = discovery.getBioExternalImage();
        ExternalImage avatarImage = discovery.getAvatarExternalImage();
        artistDiscoveryRepository.saveAndFlush(discovery
                .setSpotifyArtistId(null)
                .setMusicBrainzArtistId(null)
                .setCountryCode(null)
                .setBioExternalImage(null)
                .setAvatarExternalImage(null));
        if (bioImage != null) {
            externalImageStorage.delete(bioImage.getId());
        }
        if (avatarImage != null) {
            externalImageStorage.delete(avatarImage.getId());
        }
    }

    @Transactional
    public void clearAlbumDiscovery(AlbumDiscovery discovery) {
        albumDiscoveryRepository.save(discovery.setMusicBrainzReleaseGroupId(null));
    }

    @Transactional
    public boolean deleteAlbumIfUnused(Album album) {
        if (songRepository.countByAlbumId(album.getId()) == 0) {
            albumDiscoveryRepository.deleteByAlbumId(album.getId());
            discoveryTaskRepository.clearAlbumByAlbumId(album.getId());
            discoveryJobRepository.clearAlbumByAlbumId(album.getId());
            albumRepository.deleteById(album.getId());
            logger.debug("Deleting album '{}'.", album);
            return true;
        }
        return false;
    }

    @Transactional
    public boolean deleteGenreIfUnused(Genre genre) {
        if (songRepository.countByGenreId(genre.getId()) == 0) {
            List<ArtistGenre> artistGenres = artistGenreRepository.findByGenreId(genre.getId());
            // Remove links from artists before flush to avoid a null genre_id.
            artistGenres.forEach(artistGenre -> artistGenre.getArtist().getGenres().remove(artistGenre));
            artistGenreRepository.deleteAll(artistGenres);
            discoveryTaskRepository.clearGenreByGenreId(genre.getId());
            discoveryJobRepository.clearGenreByGenreId(genre.getId());
            genreRepository.deleteById(genre.getId());
            logger.debug("Deleting genre '{}'.", genre);
            return true;
        }
        return false;
    }

    @Transactional
    public boolean deleteArtworkIfUnused(Artwork artwork) {
        if (songRepository.countByArtworkId(artwork.getId()) == 0) {
            clearAlbumArtworkByArtworkId(artwork.getId());
            clearArtistArtworkByArtworkId(artwork.getId());
            clearGenreArtworkByArtworkId(artwork.getId());
            artworkStorage.delete(artwork.getId());
            logger.debug("Artwork '{}' has been deleted.", artwork);
            return true;
        }
        return false;
    }

    private void clearAlbumArtworkByArtworkId(String artworkId) {
        try (Stream<Album> stream = albumRepository.streamByArtworkId(artworkId)) {
            stream.forEach(album -> {
                album.setArtwork(null);
                albumRepository.save(album);
            });
        }
    }

    private void clearArtistArtworkByArtworkId(String artworkId) {
        try (Stream<Artist> stream = artistRepository.streamByArtworkId(artworkId)) {
            stream.forEach(artist -> {
                artist.setArtwork(null);
                artistRepository.save(artist);
            });
        }
    }

    private void clearGenreArtworkByArtworkId(String artworkId) {
        try (Stream<Genre> stream = genreRepository.streamByArtworkId(artworkId)) {
            stream.forEach(genre -> {
                genre.setArtwork(null);
                genreRepository.save(genre);
            });
        }
    }
}
