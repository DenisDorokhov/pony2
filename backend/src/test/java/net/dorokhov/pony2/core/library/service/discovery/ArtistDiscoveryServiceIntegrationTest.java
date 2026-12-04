package net.dorokhov.pony2.core.library.service.discovery;

import jakarta.annotation.Nullable;
import net.dorokhov.pony2.IntegrationTest;
import net.dorokhov.pony2.api.config.service.ConfigService;
import net.dorokhov.pony2.api.config.service.command.ConfigSetUpdateCommand;
import net.dorokhov.pony2.api.library.domain.*;
import net.dorokhov.pony2.api.user.domain.User;
import net.dorokhov.pony2.api.log.domain.LogMessage;
import net.dorokhov.pony2.common.JsonConverter;
import net.dorokhov.pony2.core.library.service.LibraryJobSynchronizer;
import net.dorokhov.pony2.core.library.repository.*;
import net.dorokhov.pony2.core.library.service.discovery.musicbrainz.MusicBrainzClient;
import net.dorokhov.pony2.core.library.service.discovery.musicbrainz.MusicBrainzDto;
import net.dorokhov.pony2.core.library.service.exception.DiscoveryInterruptedException;
import net.dorokhov.pony2.core.library.repository.DiscoveryCacheRepository;
import net.dorokhov.pony2.core.log.repository.LogMessageRepository;
import net.dorokhov.pony2.core.user.repository.UserRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.metadata.ChatGenerationMetadata;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.model.Generation;
import org.springframework.ai.chat.prompt.Prompt;
import org.springframework.ai.model.tool.ToolCallLimitExceededException;
import org.springframework.ai.openai.OpenAiChatModel.ResponseFormat;
import org.springframework.ai.openai.OpenAiChatOptions;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.function.Function;

import static java.util.Objects.requireNonNull;
import static net.dorokhov.pony2.core.library.service.discovery.AlbumDiscoveryService.ALBUM_TASK_COUNT;
import static net.dorokhov.pony2.core.library.service.discovery.ArtistDiscoveryService.ARTIST_TASK_COUNT;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static net.dorokhov.pony2.test.SongFixtures.song;
import static net.dorokhov.pony2.test.SpotifyArtistDataFixtures.spotifyArtistResponse;
import static net.dorokhov.pony2.test.SpotifyArtistDataFixtures.spotifyArtistStageResponses;
import static net.dorokhov.pony2.test.UserFixtures.user;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class ArtistDiscoveryServiceIntegrationTest extends IntegrationTest {

    private static final int TASKS_WITH_ONE_ALBUM = ARTIST_TASK_COUNT + ALBUM_TASK_COUNT;
    private static final int TASKS_WITH_TWO_ALBUMS = ARTIST_TASK_COUNT + 2 * ALBUM_TASK_COUNT;

    @Autowired
    private UserRepository userRepository;
    @Autowired
    private ArtistDiscoveryService service;
    @Autowired
    private ConfigService configService;
    @Autowired
    private DiscoveryTaskExecutor taskExecutor;
    @Autowired
    private LibraryJobSynchronizer jobSynchronizer;
    @Autowired
    private ArtistRepository artistRepository;
    @Autowired
    private AlbumRepository albumRepository;
    @Autowired
    private SongRepository songRepository;
    @Autowired
    private GenreRepository genreRepository;
    @Autowired
    private DiscoveryJobRepository jobRepository;
    @Autowired
    private ArtistDiscoveryRepository artistDiscoveryRepository;
    @Autowired
    private DiscoveryTaskRepository taskRepository;
    @Autowired
    private DiscoveryJobInterruptionService interruptionService;
    @Autowired
    private DiscoveryCacheRepository cacheRepository;
    @Autowired
    private LogMessageRepository logRepository;

    private LibraryJobSynchronizer.LibraryJobRegistration jobRegistration;

    @AfterEach
    void tearDown() {
        jobRegistration.close();
    }

    @BeforeEach
    void setUp() throws Exception {
        userRepository.save(user().setEmail("admin@example.com").setRoles(Set.of(User.Role.ADMIN)));
        configService.update(new ConfigSetUpdateCommand()
                .setDiscoveryEnabled(true).setLlmUrl("http://localhost:11434/v1")
                .setLlmModel("test"));
        jobRegistration = jobSynchronizer.registerDiscoveryJob();
        lenient().when(model.getOptions()).thenReturn(OpenAiChatOptions.builder().build());
        MusicBrainzClient.Session session = mock(MusicBrainzClient.Session.class);
        lenient().when(musicBrainzClient.openSession(anyString(), any(), anyBoolean())).thenReturn(session);
        lenient().when(session.searchReleaseGroups(anyString())).thenAnswer(invocation -> {
            List<MusicBrainzDto.Release> releases = albumRepository.findAll().stream()
                    .map(album -> new MusicBrainzDto.Release(album.getId(), album.getName())).toList();
            List<MusicBrainzDto.ReleaseGroup> groups = List.of(
                    new MusicBrainzDto.ReleaseGroup("group-without-artists", null, null, List.of(), null, List.of(), releases));
            return new MusicBrainzClient.ReleaseGroupSearchResult(groups,
                    JsonConverter.toJson(new MusicBrainzDto.ReleaseGroupSearch(groups.size(), 0, groups)));
        });
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void shouldCommitStartedTaskBeforeLlmAndPersistCompletedResult(boolean cacheEnabled) {
        Artist artist = saveArtist("Album");
        DiscoveryJob job = saveJob();
        List<DiscoveryProgress> progress = new ArrayList<>();
        SpotifyArtistData found = spotifyArtistData("spotify-artist");
        SpotifyArtistData result = new SpotifyArtistData(found.artist(), found.matchedAlbum(),
                null, null, "Biography".repeat(1000), null, null, found.avatarUrl());
        List<String> responses = spotifyArtistStageResponses(result);
        List<String> rawResponses = responses.stream()
                .map(response -> "Here is the result:\n```json\n" + response + "\n```\nDone.").toList();
        List<Prompt> prompts = new ArrayList<>();
        when(model.call(any(Prompt.class))).thenAnswer(invocation -> {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            Prompt prompt = invocation.getArgument(0);
            int stage = prompts.size();
            prompts.add(prompt);
            String rawResponse = rawResponses.get(stage);
            assertThat(taskRepository.findAll()).singleElement()
                    .satisfies(task -> {
                        assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.STARTED);
                        RawRequest rawRequest = JsonConverter.fromJson(JsonConverter.toJson(requireNonNull(task.getRawRequests()).getLast()), RawRequest.class);
                        if (stage == 0) {
                            assertThat(rawRequest.userPrompt()).contains("- \"Album\"");
                            assertThat(rawRequest.albumTitles()).isEqualTo(List.of("Album"));
                        } else {
                            assertThat(rawRequest.userPrompt()).isEqualTo("Confirmed Spotify artist: " + JsonConverter.toJson(result.artist()));
                            assertThat(rawRequest.albumTitles()).isNull();
                        }
                        assertThat(requireNonNull(requireNonNull(((OpenAiChatOptions) prompt.getOptions())).getResponseFormat()).getType())
                                .isEqualTo(ResponseFormat.Type.TEXT);
                        assertThat(rawRequest.systemPrompt()).isEqualTo(prompt.getInstructions().getFirst().getText());
                        assertThat(rawRequest.userPrompt()).isEqualTo(prompt.getInstructions().get(1).getText());
                        assertThat(task.getRawRequests()).hasSize(stage + 1);
                        assertThat(task.getRawResponses()).hasSize(stage);
                    });
            getTransactionTemplate().executeWithoutResult(status -> {
                List<DiscoveryTask> tasks = taskRepository.findAll().stream()
                        .filter(task -> task.getArtist() != null && task.getArtist().getId().equals(artist.getId())).toList();
                assertThat(tasks).singleElement()
                        .satisfies(task -> assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.STARTED));
            });
            return new ChatResponse(List.of(new Generation(new AssistantMessage(rawResponse))));
        });

        service.discover(job, artist, cacheEnabled, value -> {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            assertThat(taskRepository.countByJobIdAndStatus(job.getId(), DiscoveryTask.Status.COMPLETE))
                    .isEqualTo(requireNonNull(value.getValue()).getItemsComplete());
            progress.add(value);
        });
        assertThat(cacheRepository.count()).isEqualTo(cacheEnabled ? 5 : 0);
        assertThat(progress).allSatisfy(value -> assertThat(value.getStep())
                .isEqualTo(DiscoveryProgress.Step.ARTIST_PROCESSING));
        assertThat(progress).extracting(DiscoveryProgress::getValue).containsExactly(
                DiscoveryProgress.Value.of(0, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(1, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(2, TASKS_WITH_ONE_ALBUM),
                DiscoveryProgress.Value.of(3, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(4, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(5, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(6, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(TASKS_WITH_ONE_ALBUM, TASKS_WITH_ONE_ALBUM));

        getTransactionTemplate().executeWithoutResult(status -> {
            List<DiscoveryTask> tasks = taskRepository.findAll().stream()
                        .filter(task -> task.getArtist() != null && task.getArtist().getId().equals(artist.getId())).toList();
            assertThat(tasks).hasSize(ARTIST_TASK_COUNT);
            assertThat(tasks.stream().filter(task -> task.getType() == DiscoveryTaskType.SPOTIFY_ARTIST_DATA))
                    .singleElement().satisfies(task -> {
                        assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.COMPLETE);
                        assertThat(task.getType()).isEqualTo(DiscoveryTaskType.SPOTIFY_ARTIST_DATA);
                        assertThat(task.getJob().getId()).isEqualTo(job.getId());
                        assertThat(requireNonNull(task.getArtist()).getId()).isEqualTo(artist.getId());
                        assertThat(JsonConverter.fromJson(task.getResult(), SpotifyArtistData.class)).isEqualTo(result);
                        assertThat(JsonConverter.mapFromJson(task.getResult(), String.class, Object.class)).doesNotContainKey("status");
                        assertThat(task.getRawRequests()).hasSize(5);
                        assertThat(task.getRawResponses()).containsExactlyElementsOf(
                                responses.stream().map(JsonConverter::fromJson).toList());
                    });
        });
        assertTopTracksResult("[]");
    }

    @Test
    void shouldUpdateSpotifyArtistIdInDiscoveryIndex() {
        Artist artist = saveArtist("Album");
        List<String> responses = new ArrayList<>(spotifyArtistStageResponses(spotifyArtistData("first-spotify-artist")));
        responses.addAll(spotifyArtistStageResponses(spotifyArtistData("second-spotify-artist")));
        mockResponses(responses);

        service.discover(saveJob(), artist, false, null);
        ArtistDiscovery original = artistDiscoveryRepository.findByArtistId(artist.getId()).orElseThrow();
        assertThat(original.getSpotifyArtistId()).isEqualTo("first-spotify-artist");

        service.discover(saveJob(), artist, false, null);

        assertThat(artistDiscoveryRepository.findByArtistId(artist.getId())).get().satisfies(index -> {
            assertThat(index.getId()).isEqualTo(original.getId());
            assertThat(index.getCreationDate()).isEqualTo(original.getCreationDate());
            assertThat(index.getUpdateDate()).isNotNull();
            assertThat(index.getSpotifyArtistId()).isEqualTo("second-spotify-artist");
        });
        assertThat(artistDiscoveryRepository.count()).isOne();
        assertThat(artistDataTasks()).hasSize(2)
                .allSatisfy(task -> assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.COMPLETE));
    }

    @Test
    void shouldRestoreDiscoveryIndexFromCachedSpotifyArtistData() {
        Artist artist = saveArtist("Album");
        mockResponses(spotifyArtistStageResponses(spotifyArtistData("spotify-artist")));
        service.discover(saveJob(), artist, true, null);
        ArtistDiscovery index = artistDiscoveryRepository.findByArtistId(artist.getId()).orElseThrow();
        artistDiscoveryRepository.deleteById(index.getId());
        clearInvocations(model);
        List<DiscoveryProgress> progress = new ArrayList<>();

        service.discover(saveJob(), artist, true, progress::add);

        assertThat(progress).extracting(DiscoveryProgress::getValue).containsExactly(
                DiscoveryProgress.Value.of(0, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(1, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(2, TASKS_WITH_ONE_ALBUM),
                DiscoveryProgress.Value.of(3, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(4, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(5, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(6, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(TASKS_WITH_ONE_ALBUM, TASKS_WITH_ONE_ALBUM));
        assertThat(artistDiscoveryRepository.findByArtistId(artist.getId())).get()
                .extracting(ArtistDiscovery::getSpotifyArtistId).isEqualTo("spotify-artist");
        assertThat(artistDiscoveryRepository.count()).isOne();
        verify(model, never()).call(any(Prompt.class));
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void shouldRollBackCompletedTaskAndIndexWhenIndexSavingFails(boolean existingIndex) {
        Artist artist = saveArtist("Album");
        ArtistDiscovery previousIndex = existingIndex ? saveIndex(artist) : null;
        // Pass response validation but exceed the database column length to force a transaction rollback.
        SpotifyArtistData result = spotifyArtistData("x".repeat(256));
        mockResponses(spotifyArtistStageResponses(result));

        service.discover(saveJob(), artist, false, null);

        assertThat(artistDataTasks()).singleElement().satisfies(task -> {
            assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.FAILED);
            assertThat(task.getResult()).contains("Value too long", "SPOTIFY_ARTIST_ID");
        });
        if (previousIndex == null) {
            assertThat(artistDiscoveryRepository.count()).isZero();
        } else {
            assertThat(artistDiscoveryRepository.findByArtistId(artist.getId())).get().satisfies(index -> {
                assertThat(index.getId()).isEqualTo(previousIndex.getId());
                assertThat(index.getSpotifyArtistId()).isEqualTo("previous-spotify-artist");
            });
            assertThat(artistDiscoveryRepository.count()).isOne();
        }
    }

    @Test
    void shouldPersistRawExchangeFromCache() {
        Artist artist = saveArtist("Album");
        String result = spotifyArtistResponse("NOT_FOUND");
        String rawResponse = "Here is the result:\n```json\n" + result + "\n```\nDone.";
        when(model.call(any(Prompt.class)))
                .thenReturn(new ChatResponse(List.of(new Generation(new AssistantMessage(rawResponse)))));
        service.discover(saveJob(), artist, true, null);
        DiscoveryTask originalTask = artistDataTasks().getFirst();
        clearInvocations(model);

        service.discover(saveJob(), artist, true, null);

        assertThat(taskRepository.findAll()).hasSize(2 * TASKS_WITH_ONE_ALBUM);
        assertThat(artistDataTasks()).hasSize(2).allSatisfy(task -> {
            assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.COMPLETE);
            assertThat(task.getRawRequests()).isEqualTo(originalTask.getRawRequests());
            assertThat(task.getRawResponses()).containsExactly(JsonConverter.fromJson(result));
        });
        verify(model, never()).call(any(Prompt.class));
    }

    @ParameterizedTest
    @ValueSource(strings = {"not JSON", "{\"status\":\"FOUND\"}"})
    void shouldPersistRawExchangeWhenResponseIsInvalid(String rawResponse) {
        Artist artist = saveArtist("Album");
        saveIndex(artist);
        when(model.call(any(Prompt.class)))
                .thenReturn(new ChatResponse(List.of(new Generation(new AssistantMessage(rawResponse)))));

        service.discover(saveJob(), artist, true, null);

        assertThat(artistDataTasks()).singleElement().satisfies(task -> {
            assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.FAILED);
            assertThat(task.getRawRequests()).isNotEmpty();
            assertThat(task.getRawResponses())
                    .containsExactly(JsonConverter.fromJsonOrString(rawResponse), JsonConverter.fromJsonOrString(rawResponse), JsonConverter.fromJsonOrString(rawResponse), JsonConverter.fromJsonOrString(rawResponse));
            assertThat(task.getResult()).isNotBlank();
        });
        assertFailedTopTracks();
        assertThat(cacheRepository.count()).isZero();
        assertThat(artistDiscoveryRepository.findByArtistId(artist.getId())).get()
                .extracting(ArtistDiscovery::getSpotifyArtistId).isEqualTo("previous-spotify-artist");
    }

    @Test
    void shouldReadSpotifyArtistIdFromPreviousTask() {
        Artist artist = saveArtist("Album");
        DiscoveryJob job = saveJob();
        SpotifyArtistData artistData = spotifyArtistData("spotify-artist");
        List<String> tracks = List.of("track-1", "track-2");

        executeTask(job, artist, DiscoveryTaskType.SPOTIFY_ARTIST_DATA, task -> artistData);
        executeTask(job, artist, DiscoveryTaskType.SPOTIFY_TOP_TRACKS, task -> {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            assertThat(requireNonNull(task.getArtist()).getId()).isEqualTo(artist.getId());
            DiscoveryTask previousTask = artistDataTasks().getFirst();
            assertThat(previousTask.getStatus()).isEqualTo(DiscoveryTask.Status.COMPLETE);
            SpotifyArtistData previousResult = JsonConverter.fromJson(previousTask.getResult(), SpotifyArtistData.class);
            assertThat(previousResult.artist().id()).isEqualTo("spotify-artist");
            return tracks;
        });

        getTransactionTemplate().executeWithoutResult(status -> {
            List<DiscoveryTask> persistedTasks = taskRepository.findAll();
            assertThat(persistedTasks).extracting(DiscoveryTask::getStatus)
                    .containsOnly(DiscoveryTask.Status.COMPLETE);
            assertThat(persistedTasks).extracting(DiscoveryTask::getResult)
                    .containsExactlyInAnyOrder(JsonConverter.toJson(artistData), JsonConverter.toJson(tracks));
        });
    }

    @Test
    void shouldPersistFailedTaskWhenLlmFails() {
        Artist artist = saveArtist("Album");
        saveIndex(artist);
        when(model.call(any(Prompt.class))).thenThrow(new IllegalStateException("Browser unavailable"));
        List<DiscoveryProgress> progress = new ArrayList<>();

        service.discover(saveJob(), artist, true, progress::add);

        assertThat(progress).extracting(DiscoveryProgress::getValue).containsExactly(
                DiscoveryProgress.Value.of(0, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(1, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(2, TASKS_WITH_ONE_ALBUM),
                DiscoveryProgress.Value.of(3, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(4, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(5, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(6, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(TASKS_WITH_ONE_ALBUM, TASKS_WITH_ONE_ALBUM));
        assertThat(artistDataTasks()).singleElement().satisfies(task -> {
            assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.FAILED);
            assertThat(task.getResult()).contains("Browser unavailable");
            assertThat(task.getRawRequests()).isNotEmpty();
            assertThat(task.getRawResponses()).isEmpty();
        });
        assertFailedTopTracks();
        assertThat(artistDiscoveryRepository.findByArtistId(artist.getId())).get()
                .extracting(ArtistDiscovery::getSpotifyArtistId).isEqualTo("previous-spotify-artist");
        verify(model).call(any(Prompt.class));
        assertThat(logRepository.findAll()).anySatisfy(log -> {
            assertThat(log.getLevel()).isEqualTo(LogMessage.Level.ERROR);
            assertThat(log.getText()).isEqualTo("Could not discover Spotify data for artist '" + artist.getName() + "'.");
        });
    }

    @ParameterizedTest
    @ValueSource(ints = {0, 1, 2, 3, 4})
    void shouldCompleteWithoutResultWhenSpotifyStageExceedsToolCallLimit(int limitedStage) {
        Artist artist = saveArtist("Album");
        saveIndex(artist);
        List<ChatResponse> responses = new ArrayList<>(spotifyArtistStageResponses(spotifyArtistData("spotify-artist"))
                .subList(0, limitedStage).stream().map(this::chatResponse).toList());
        responses.add(new ChatResponse(List.of(new Generation(new AssistantMessage("Tool call limit reached"),
                ChatGenerationMetadata.builder().finishReason(ToolCallLimitExceededException.FINISH_REASON).build()))));
        when(model.call(any(Prompt.class))).thenAnswer(invocation -> responses.removeFirst());

        service.discover(saveJob(), artist, true, null);

        assertThat(artistDataTasks()).singleElement().satisfies(task -> {
            assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.COMPLETE);
            assertThat(task.getResult()).isNull();
        });
        assertThat(artistDiscoveryRepository.findByArtistId(artist.getId())).get()
                .extracting(ArtistDiscovery::getSpotifyArtistId).isNull();
        assertTopTracksResult(null);
        assertThat(cacheRepository.count()).isEqualTo(limitedStage);
        verify(model, times(limitedStage + 1)).call(any(Prompt.class));
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void shouldCompleteTaskAndClearSpotifyArtistIdWithoutCallingLlmForSingleNullAlbum(boolean existingIndex) {
        Artist artist = saveArtist(null);
        List<DiscoveryProgress> progress = new ArrayList<>();
        if (existingIndex) {
            saveIndex(artist);
        }

        service.discover(saveJob(), artist, true, progress::add);

        assertThat(progress).extracting(DiscoveryProgress::getValue).containsExactly(
                DiscoveryProgress.Value.of(0, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(1, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(2, TASKS_WITH_ONE_ALBUM),
                DiscoveryProgress.Value.of(3, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(4, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(5, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(6, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(TASKS_WITH_ONE_ALBUM, TASKS_WITH_ONE_ALBUM));
        assertThat(artistDataTasks()).singleElement().satisfies(task -> {
            assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.COMPLETE);
            assertThat(task.getResult()).isNull();
            assertThat(task.getRawRequests()).isNull();
            assertThat(task.getRawResponses()).isNull();
        });
        assertTopTracksResult(null);
        assertThat(artistDataTasks()).singleElement().satisfies(task ->
                assertThat(requireNonNull(task.getArtist()).getId()).isEqualTo(artist.getId()));
        assertThat(cacheRepository.count()).isZero();
        assertThat(artistDiscoveryRepository.findByArtistId(artist.getId())).get()
                .extracting(ArtistDiscovery::getSpotifyArtistId).isNull();
        assertThat(artistDiscoveryRepository.count()).isOne();
        assertThat(logRepository.findAll()).isEmpty();
        verify(model, never()).call(any(Prompt.class));
    }

    @Test
    void shouldLoadAlbumsAndReleaseTransactionDuringSpotifyDiscovery() {
        Artist artist = saveArtist("Album");
        albumRepository.save(new Album().setArtist(artist).setName("Z album").setYear(2000));
        String result = spotifyArtistResponse("NOT_FOUND");
        when(model.call(any(Prompt.class))).thenAnswer(invocation -> {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            Prompt prompt = invocation.getArgument(0);
            if (requireNonNull(requireNonNull(((OpenAiChatOptions) prompt.getOptions())).getResponseFormat()).getType() == ResponseFormat.Type.TEXT) {
                assertThat(prompt.getInstructions().get(1).getText())
                        .contains("Artist name: \"Artist\"", "- \"Z album\" (year: 2000)\n- \"Album\"");
            }
            return chatResponse(result);
        });

        service.discover(saveJob(), artist, true, null);

        assertThat(artistDataTasks()).singleElement().satisfies(task -> {
            assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.COMPLETE);
            assertThat(task.getResult()).isNull();
        });
        assertTopTracksResult(null);
        assertThat(cacheRepository.count()).isEqualTo(1);
    }

    @ParameterizedTest
    @ValueSource(strings = {"NOT_FOUND", "AMBIGUOUS"})
    void shouldCompleteTopTracksWithoutMatchingWhenArtistWasNotFound(String status) {
        Artist artist = saveArtist("Album");
        String result = spotifyArtistResponse(status);
        when(model.call(any(Prompt.class))).thenReturn(chatResponse(result));

        service.discover(saveJob(), artist, true, null);

        assertTopTracksResult(null);
        assertThat(artistDataTasks()).singleElement().satisfies(task -> {
            assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.COMPLETE);
            assertThat(task.getResult()).isNull();
            assertThat(task.getRawResponses()).containsExactly(JsonConverter.fromJsonOrString(result));
        });
        ArtistDiscovery original = artistDiscoveryRepository.findByArtistId(artist.getId()).orElseThrow();
        assertThat(original.getSpotifyArtistId()).isNull();
        artistDiscoveryRepository.save(original.setSpotifyArtistId("previous-spotify-artist"));

        service.discover(saveJob(), artist, true, null);

        assertThat(artistDiscoveryRepository.findByArtistId(artist.getId())).get().satisfies(index -> {
            assertThat(index.getId()).isEqualTo(original.getId());
            assertThat(index.getSpotifyArtistId()).isNull();
        });
        assertThat(artistDiscoveryRepository.count()).isOne();
        assertThat(artistDataTasks()).hasSize(2).allSatisfy(task -> assertThat(task.getResult()).isNull());
        verify(model).call(any(Prompt.class));
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void shouldCompleteTopTracksWithoutMatchingWhenTopTracksAreAbsent(boolean emptyList) {
        SpotifyArtistData found = spotifyArtistData("spotify-artist");
        SpotifyArtistData result = new SpotifyArtistData(found.artist(), found.matchedAlbum(),
                emptyList ? List.of() : null, null, null, null, null, null);
        mockResponses(spotifyArtistStageResponses(result));

        service.discover(saveJob(), saveArtist("Album"), true, null);

        assertTopTracksResult("[]");
        verify(model, times(5)).call(any(Prompt.class));
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void shouldMatchTopTracksInOrderAndPersistBothExchanges(boolean cacheEnabled) {
        Artist artist = saveArtist("Album");
        Album album = albumRepository.findAll().getFirst();
        Album otherAlbum = albumRepository.save(new Album().setArtist(artist).setName("Other album"));
        Genre genre = genreRepository.save(new Genre().setName("Genre"));
        Song first = songRepository.save(song().setPath("first").setName("First").setTrackNumber(1).setAlbum(album).setGenre(genre));
        Song second = songRepository.save(song().setPath("second").setName("Second").setTrackNumber(2).setAlbum(album).setGenre(genre));
        Song other = songRepository.save(song().setPath("other").setName("Other").setAlbum(otherAlbum).setGenre(genre));
        SpotifyArtistData found = spotifyArtistData("spotify-artist");
        SpotifyArtistData result = new SpotifyArtistData(found.artist(), found.matchedAlbum(),
                List.of(topTrack("second", "Second", "spotify-album"), topTrack("missing", "Missing", "missing-album"),
                        topTrack("first", "First", "spotify-album")), null, null, null, null, null);
        String albumResponse = """
                {"albumMatches":[
                    {"spotifyAlbumId":"spotify-album","databaseAlbumId":"%s"},
                    {"spotifyAlbumId":"missing-album","databaseAlbumId":null}
                ]}
                """.formatted(album.getId());
        String trackResponse = """
                {"trackMatches":[
                    {"databaseTrackId":"%s"},
                    {"databaseTrackId":null},
                    {"databaseTrackId":"%s"}
                ]}
                """.formatted(second.getId(), first.getId());
        List<String> responses = new ArrayList<>(spotifyArtistStageResponses(result));
        responses.addAll(List.of(albumResponse, trackResponse));
        List<Prompt> prompts = new ArrayList<>();
        List<DiscoveryProgress> progress = new ArrayList<>();
        when(model.call(any(Prompt.class))).thenAnswer(invocation -> {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            Prompt prompt = invocation.getArgument(0);
            prompts.add(prompt);
            assertThat(progress.getLast().getValue()).isEqualTo(
                    DiscoveryProgress.Value.of(prompts.size() <= 5 ? 0 : 4 + 2 * ALBUM_TASK_COUNT, TASKS_WITH_TWO_ALBUMS));
            if (prompts.size() > 5) {
                assertThat(artistDataTasks()).singleElement()
                        .satisfies(task -> assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.COMPLETE));
                assertThat(artistDiscoveryRepository.findByArtistId(artist.getId())).get()
                        .extracting(ArtistDiscovery::getSpotifyArtistId).isEqualTo("spotify-artist");
                assertThat(topTracksTasks()).singleElement()
                        .satisfies(task -> assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.STARTED));
            }
            String response = responses.removeFirst();
            return new ChatResponse(List.of(new Generation(new AssistantMessage(response))));
        });

        service.discover(saveJob(), artist, cacheEnabled, progress::add);

        assertThat(progress).extracting(DiscoveryProgress::getValue).containsExactly(
                DiscoveryProgress.Value.of(0, TASKS_WITH_TWO_ALBUMS), DiscoveryProgress.Value.of(1, TASKS_WITH_TWO_ALBUMS), DiscoveryProgress.Value.of(2, TASKS_WITH_TWO_ALBUMS),
                DiscoveryProgress.Value.of(3, TASKS_WITH_TWO_ALBUMS), DiscoveryProgress.Value.of(4, TASKS_WITH_TWO_ALBUMS), DiscoveryProgress.Value.of(5, TASKS_WITH_TWO_ALBUMS), DiscoveryProgress.Value.of(6, TASKS_WITH_TWO_ALBUMS), DiscoveryProgress.Value.of(7, TASKS_WITH_TWO_ALBUMS), DiscoveryProgress.Value.of(TASKS_WITH_TWO_ALBUMS, TASKS_WITH_TWO_ALBUMS));
        assertThat(topTracksTasks()).singleElement().satisfies(task -> {
            assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.COMPLETE);
            assertThat(JsonConverter.fromJson(task.getResult(), String[].class)).containsExactly(second.getId(), null, first.getId());
            assertThat(task.getRawResponses()).containsExactly(JsonConverter.fromJsonOrString(albumResponse), JsonConverter.fromJsonOrString(trackResponse));
            assertThat(task.getRawRequests()).hasSize(2);
            assertThat(requireNonNull(task.getArtist()).getId()).isEqualTo(artist.getId());
        });
        assertThat(prompts).hasSize(7);
        assertThat(prompts.get(5).getInstructions().get(1).getText()).contains(album.getId(), otherAlbum.getId());
        assertThat(prompts.get(6).getInstructions().get(1).getText()).contains(first.getId(), second.getId()).doesNotContain(other.getId());
        assertThat(cacheRepository.count()).isEqualTo(cacheEnabled ? 7 : 0);
    }

    @Test
    void shouldCompleteTopTracksWhenEveryTrackIsUnmatched() {
        Artist artist = saveArtist("Album");
        SpotifyArtistData found = spotifyArtistData("spotify-artist");
        SpotifyArtistData result = new SpotifyArtistData(found.artist(), found.matchedAlbum(),
                List.of(topTrack("missing", "Missing", "missing-album")), null, null, null, null, null);
        String albumResponse = """
                {"albumMatches":[{"spotifyAlbumId":"missing-album","databaseAlbumId":null}]}
                """;
        List<String> responses = new ArrayList<>(spotifyArtistStageResponses(result));
        responses.add(albumResponse);
        mockResponses(responses);

        service.discover(saveJob(), artist, true, null);

        assertThat(topTracksTasks()).singleElement().satisfies(task -> {
            assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.COMPLETE);
            assertThat(task.getResult()).isNull();
            assertThat(task.getRawRequests()).hasSize(1);
            assertThat(task.getRawResponses()).hasSize(1);
        });
        verify(model, times(6)).call(any(Prompt.class));
    }

    @Test
    void shouldInterruptTopTracksWhenCancelledDuringAlbumMatching() {
        Artist artist = saveArtist("Album");
        List<DiscoveryProgress> progress = new ArrayList<>();
        SpotifyArtistData found = spotifyArtistData("spotify-artist");
        SpotifyArtistData result = new SpotifyArtistData(found.artist(), found.matchedAlbum(),
                List.of(topTrack("track", "Track", "spotify-album")), null, null, null, null, null);
        List<String> responses = new ArrayList<>(spotifyArtistStageResponses(result));
        when(model.call(any(Prompt.class))).thenAnswer(invocation -> {
            if (responses.isEmpty()) {
                jobSynchronizer.cancelDiscovery();
                return chatResponse("{}");
            }
            return chatResponse(responses.removeFirst());
        });

        assertThatThrownBy(() -> service.discover(saveJob(), artist, true, progress::add)).isInstanceOf(DiscoveryInterruptedException.class);

        assertThat(progress).extracting(DiscoveryProgress::getValue).containsExactly(
                DiscoveryProgress.Value.of(0, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(1, TASKS_WITH_ONE_ALBUM),
                DiscoveryProgress.Value.of(2, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(3, TASKS_WITH_ONE_ALBUM),
                DiscoveryProgress.Value.of(4, TASKS_WITH_ONE_ALBUM), DiscoveryProgress.Value.of(5, TASKS_WITH_ONE_ALBUM));
        assertThat(artistDataTasks()).singleElement()
                .satisfies(task -> assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.COMPLETE));
        assertThat(topTracksTasks()).singleElement().satisfies(task -> {
            assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.INTERRUPTED);
            assertThat(task.getResult()).isNull();
            assertThat(task.getRawResponses()).isEmpty();
        });
        assertThat(cacheRepository.count()).isEqualTo(5);
        verify(model, times(6)).call(any(Prompt.class));
    }

    @Test
    void shouldPersistInterruptedTaskAndRecoverUnfinishedTasksOnStartup() {
        Artist artist = saveArtist("Album");
        saveIndex(artist);
        DiscoveryJob job = saveJob();
        when(model.call(any(Prompt.class))).thenThrow(new DiscoveryInterruptedException());

        assertThatThrownBy(() -> service.discover(job, artist, true, null)).isInstanceOf(DiscoveryInterruptedException.class);

        DiscoveryTask interruptedTask = taskRepository.findAll().getFirst();
        assertThat(interruptedTask.getStatus()).isEqualTo(DiscoveryTask.Status.INTERRUPTED);
        assertThat(artistDiscoveryRepository.findByArtistId(artist.getId())).get()
                .extracting(ArtistDiscovery::getSpotifyArtistId).isEqualTo("previous-spotify-artist");
        assertThat(interruptedTask.getResult()).isNull();
        assertThat(interruptedTask.getRawRequests()).isNotEmpty();
        assertThat(interruptedTask.getRawResponses()).isEmpty();
        DiscoveryTask unfinishedTask = saveTask(job, DiscoveryTask.Status.STARTED, null);
        assertThat(cacheRepository.count()).isZero();
        assertThat(logRepository.findAll()).noneMatch(log -> log.getLevel() == LogMessage.Level.ERROR);
        jobRepository.save(job.setStatus(DiscoveryJob.Status.INTERRUPTED));

        DiscoveryJob failedJob = jobRepository.save(saveJob().setStatus(DiscoveryJob.Status.FAILED));
        DiscoveryTask completedTask = saveTask(failedJob, DiscoveryTask.Status.COMPLETE, "completed result");
        DiscoveryTask failedTask = saveTask(failedJob, DiscoveryTask.Status.FAILED, "failed result");

        interruptionService.markCurrentJobsAsInterrupted();
        interruptionService.markCurrentJobsAsInterrupted();

        assertThat(taskRepository.findById(unfinishedTask.getId())).get().satisfies(task -> {
            assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.INTERRUPTED);
            assertThat(task.getResult()).isNull();
            assertThat(task.getRawRequests()).isEqualTo(unfinishedTask.getRawRequests());
            assertThat(task.getRawResponses()).isNull();
        });
        assertThat(taskRepository.findById(completedTask.getId())).get().satisfies(task -> {
            assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.COMPLETE);
            assertThat(task.getResult()).isEqualTo("completed result");
        });
        assertThat(taskRepository.findById(failedTask.getId())).get().satisfies(task -> {
            assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.FAILED);
            assertThat(task.getResult()).isEqualTo("failed result");
        });
        assertThat(jobRepository.findById(job.getId())).get()
                .satisfies(value -> assertThat(value.getStatus()).isEqualTo(DiscoveryJob.Status.INTERRUPTED));
        assertThat(jobRepository.findById(failedJob.getId())).get()
                .satisfies(value -> assertThat(value.getStatus()).isEqualTo(DiscoveryJob.Status.FAILED));
    }

    @Test
    void shouldPersistInterruptionAndSkipCacheWhenCancelledDuringLlmCall() {
        Artist artist = saveArtist("Album");
        DiscoveryJob job = saveJob();
        List<DiscoveryProgress> progress = new ArrayList<>();
        when(model.call(any(Prompt.class))).thenAnswer(invocation -> {
            jobSynchronizer.cancelDiscovery();
            return chatResponse(spotifyArtistData("spotify-artist"));
        });

        assertThatThrownBy(() -> service.discover(job, artist, true, progress::add))
                .isInstanceOf(DiscoveryInterruptedException.class);
        assertThat(progress).extracting(DiscoveryProgress::getValue).containsExactly(DiscoveryProgress.Value.of(0, TASKS_WITH_ONE_ALBUM));
        assertThat(taskRepository.findAll()).singleElement().satisfies(task -> {
            assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.INTERRUPTED);
            assertThat(task.getResult()).isNull();
            assertThat(task.getRawResponses()).isEmpty();
        });
        assertThat(cacheRepository.count()).isZero();
        assertThat(logRepository.findAll()).noneMatch(log -> log.getLevel() == LogMessage.Level.ERROR);
    }

    private record RawRequest(String systemPrompt, String userPrompt, List<String> albumTitles) {}

    private void mockResponses(List<String> responses) {
        List<String> remaining = new ArrayList<>(responses);
        when(model.call(any(Prompt.class))).thenAnswer(invocation -> chatResponse(remaining.removeFirst()));
    }

    private List<DiscoveryTask> artistDataTasks() {
        return taskRepository.findAll().stream().filter(task -> task.getType() == DiscoveryTaskType.SPOTIFY_ARTIST_DATA).toList();
    }

    private List<DiscoveryTask> topTracksTasks() {
        return taskRepository.findAll().stream().filter(task -> task.getType() == DiscoveryTaskType.SPOTIFY_TOP_TRACKS).toList();
    }

    private void assertTopTracksResult(@Nullable String result) {
        assertThat(topTracksTasks()).singleElement().satisfies(task -> {
            assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.COMPLETE);
            assertThat(task.getResult()).isEqualTo(result);
            assertThat(task.getRawRequests()).isNull();
            assertThat(task.getRawResponses()).isNull();
        });
    }

    private void assertFailedTopTracks() {
        assertThat(topTracksTasks()).singleElement().satisfies(task -> {
            assertThat(task.getStatus()).isEqualTo(DiscoveryTask.Status.FAILED);
            assertThat(task.getResult()).contains("No completed SPOTIFY_ARTIST_DATA task");
            assertThat(task.getRawRequests()).isNull();
            assertThat(task.getRawResponses()).isNull();
        });
    }

    private SpotifyArtistData.TopTrack topTrack(String id, String title, String albumId) {
        return new SpotifyArtistData.TopTrack(id, title, "https://open.spotify.com/track/" + id,
                "Album", albumId, "https://open.spotify.com/album/" + albumId);
    }

    private DiscoveryTask saveTask(DiscoveryJob job, DiscoveryTask.Status status, String result) {
        return taskRepository.save(new DiscoveryTask()
                .setJob(job)
                .setType(DiscoveryTaskType.SPOTIFY_ARTIST_DATA)
                .setStatus(status)
                .setResult(result));
    }

    private ChatResponse chatResponse(SpotifyArtistData result) {
        return new ChatResponse(List.of(new Generation(new AssistantMessage(spotifyArtistResponse(result)))));
    }

    private ChatResponse chatResponse(String result) {
        return new ChatResponse(List.of(new Generation(new AssistantMessage(result))));
    }

    private Artist saveArtist(String albumTitle) {
        Artist artist = artistRepository.save(new Artist().setName("Artist"));
        albumRepository.save(new Album().setArtist(artist).setName(albumTitle));
        return artist;
    }

    private ArtistDiscovery saveIndex(Artist artist) {
        return artistDiscoveryRepository.save(new ArtistDiscovery()
                .setArtist(artist)
                .setSpotifyArtistId("previous-spotify-artist"));
    }

    private DiscoveryJob saveJob() {
        return jobRepository.save(new DiscoveryJob()
                .setType(DiscoveryType.ARTIST)
                .setStatus(DiscoveryJob.Status.STARTED));
    }

    private <R> void executeTask(DiscoveryJob job, Artist artist, DiscoveryTaskType type,
                                  Function<DiscoveryTask, R> action) {
        taskExecutor.execute(new DiscoveryTaskExecution<R>() {
            @Override
            public DiscoveryTask startTask() {
                return ReflectionTestUtils.invokeMethod(service, "startTask", job, artist, type);
            }

            @Override
            public R executeTask(DiscoveryTask task) {
                return action.apply(task);
            }
        });
        assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
    }

    private SpotifyArtistData spotifyArtistData(String spotifyArtistId) {
        return new SpotifyArtistData(
                new SpotifyArtistData.SpotifyArtist(spotifyArtistId, "Artist", "https://open.spotify.com/artist/" + spotifyArtistId),
                new SpotifyArtistData.MatchedAlbum("Album", "Album", "spotify-album", "https://open.spotify.com/album/spotify-album"),
                null, null, null, null, null, null);
    }
}
