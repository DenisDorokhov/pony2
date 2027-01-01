package net.dorokhov.pony2.web.controller;

import jakarta.validation.Valid;
import net.dorokhov.pony2.web.dto.*;
import net.dorokhov.pony2.web.service.LibraryFacade;
import net.dorokhov.pony2.web.service.ScanFacade;
import net.dorokhov.pony2.web.service.exception.ObjectNotFoundException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

import static org.springframework.http.MediaType.APPLICATION_JSON_VALUE;

@RestController
@RequestMapping(produces = APPLICATION_JSON_VALUE)
public class LibraryController implements ErrorHandlingController {

    private final LibraryFacade libraryFacade;
    private final ScanFacade scanFacade;

    public LibraryController(LibraryFacade libraryFacade, ScanFacade scanFacade) {
        this.libraryFacade = libraryFacade;
        this.scanFacade = scanFacade;
    }
    
    @PostMapping("/api/library/songs/fetchByIds")
    public List<SongDetailsDto> getSongs(@RequestBody List<String> songIds) {
        return libraryFacade.getSongs(songIds);
    }

    @GetMapping("/api/library/artists")
    public List<ArtistDetailsDto> getArtists() {
        return libraryFacade.getArtists();
    }

    @GetMapping("/api/library/imageIds")
    public ResponseEntity<ImageIdsDto> getImageIds() {
        return libraryFacade.getImageIds()
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).build());
    }

    @GetMapping("/api/library/artistSongs/{artistId}")
    public ArtistSongsDto getArtistSongs(@PathVariable String artistId) throws ObjectNotFoundException {
        return libraryFacade.getArtistSongs(artistId);
    }

    @GetMapping("/api/library/artistSongs/byAlbum/{albumId}")
    public ArtistSongsDto getArtistSongsByAlbum(@PathVariable String albumId) throws ObjectNotFoundException {
        return libraryFacade.getArtistSongsByAlbum(albumId);
    }

    @GetMapping("/api/library/artistBiography/{artistId}")
    public ArtistBiographyDto getArtistBiography(@PathVariable String artistId) throws ObjectNotFoundException {
        return libraryFacade.getArtistBiography(artistId);
    }

    @GetMapping("/api/library/genres")
    public List<GenreDto> getGenres() {
        return libraryFacade.getGenres();
    }

    @GetMapping("/api/library/search")
    public SearchResultDto search(@RequestParam String query) {
        return libraryFacade.search(query);
    }

    @PostMapping("/api/library/fetchRandomSongs")
    public List<SongDetailsDto> getGenreRandomSongs(@Valid @RequestBody RandomSongsRequestDto request) {
        return libraryFacade.getRandomSongs(request);
    }

    @GetMapping("/api/library/scanStatistics")
    public OptionalResponseDto<ScanStatisticsDto> getStatistics() {
        return scanFacade.getScanStatistics();
    }
}
