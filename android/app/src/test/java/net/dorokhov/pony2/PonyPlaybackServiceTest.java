package net.dorokhov.pony2;

import android.os.Handler;
import android.os.Looper;
import android.util.AtomicFile;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.ByteArrayDataSource;
import androidx.media3.exoplayer.source.ProgressiveMediaSource;
import com.getcapacitor.JSObject;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Protocol;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.json.JSONArray;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.android.controller.ServiceController;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.Implementation;
import org.robolectric.annotation.Implements;
import org.robolectric.util.ReflectionHelpers;

import java.io.File;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

@UnstableApi
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 36, shadows = PonyPlaybackServiceTest.ShadowAtomicFile.class)
public class PonyPlaybackServiceTest {

    // On Windows, File.renameTo cannot replace an existing file as it does on Android.
    @Implements(AtomicFile.class)
    public static class ShadowAtomicFile {
        @Implementation
        protected static void rename(File source, File target) throws IOException {
            Files.move(source.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING);
        }
    }

    private static final HttpUrl ORIGIN = HttpUrl.get("https://pony.example.org/");
    private static final String ARTWORK = "/api/file/artwork/large/cover";
    private static final String FILE = PlaybackQueueState.resolveQueueStateFileName(ORIGIN.toString(), "user");
    private static final String SONGS = """
            [{"song":{"id":"a"},"albumDetails":{"album":{},"artist":{"id":"artist"}}}]
            """;

    private final List<String> requests = new CopyOnWriteArrayList<>();
    private final List<JSObject> snapshots = new ArrayList<>();
    private final Consumer<JSObject> listener = snapshots::add;
    private ServiceController<PonyPlaybackService> controller;
    private PonyPlaybackService service;

    @Before
    public void start() {
        controller = Robolectric.buildService(PonyPlaybackService.class).create();
        service = controller.get();
        service.configureSession(new PonySessionStore.Credentials(ORIGIN, "user", "token"));
        PlaybackSession session = ReflectionHelpers.getField(service, "session");
        // ExoPlayer prepares the audio even when the selected track is paused.
        byte[] audio = silentWav();
        ReflectionHelpers.setField(session, "sources", new ProgressiveMediaSource.Factory(() -> new ByteArrayDataSource(audio)));
        ReflectionHelpers.setField(session, "client", new OkHttpClient.Builder().addInterceptor(chain -> {
            requests.add(chain.request().url().encodedPath());
            return new Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                    .code(200).message("OK").body(ResponseBody.create(SONGS, MediaType.get("application/json"))).build();
        }).build());
    }

    private static byte[] silentWav() {
        // A 44-byte WAV header followed by one second of zero-filled 16-bit mono PCM.
        int sampleRate = 8000;
        int dataSize = sampleRate * Short.BYTES;
        return ByteBuffer.allocate(44 + dataSize).order(ByteOrder.LITTLE_ENDIAN)
                .put("RIFF".getBytes(StandardCharsets.US_ASCII)).putInt(36 + dataSize)
                .put("WAVEfmt ".getBytes(StandardCharsets.US_ASCII)).putInt(16)
                .putShort((short) 1).putShort((short) 1).putInt(sampleRate).putInt(sampleRate * Short.BYTES)
                .putShort((short) Short.BYTES).putShort((short) 16)
                .put("data".getBytes(StandardCharsets.US_ASCII)).putInt(dataSize).array();
    }

    @After
    public void stop() {
        controller.destroy();
    }

    @Test
    public void closingOfflinePreservesIdsAndPosition() throws Exception {
        PlaybackQueueState saved = new PlaybackQueueState(List.of("a", "b"), List.of("b", "a"), 1, 12345, "SHUFFLE");
        saved.storeState(service, FILE);
        attach(true);
        service.command(new JSONArray().put(new JSObject().put("action", "setMode").put("mode", "NORMAL")), null);
        service.clearSession();
        assertEquals(saved, readQueue());
        assertTrue(requests.isEmpty());
    }

    private PlaybackQueueState readQueue() throws Exception {
        CompletableFuture<PlaybackQueueState> read = new CompletableFuture<>();
        PlaybackQueueState.loadQueueState(service, FILE, new Handler(Looper.getMainLooper()), (state, error) -> {
            if (error == null) {
                read.complete(state);
            } else {
                read.completeExceptionally(error);
            }
        });
        return await(read);
    }

    private PonyConnectivityPlugin attach(boolean offline) throws Exception {
        PonyConnectivityPlugin connectivity = new PonyConnectivityPlugin() {
            @Override
            boolean isOffline(HttpUrl origin) {
                assertEquals(ORIGIN, origin);
                return offline;
            }
        };
        CompletableFuture<Boolean> attached = new CompletableFuture<>();
        service.attach(listener, connectivity, attached::complete);
        assertTrue(await(attached));
        return connectivity;
    }

    private <T> T await(CompletableFuture<T> result) throws Exception {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        while (!result.isDone() && System.nanoTime() < deadline) {
            shadowOf(Looper.getMainLooper()).idle();
            Thread.sleep(1);
        }
        return result.get(1, TimeUnit.SECONDS);
    }

    @Test
    public void artworkCanUseTheNetworkOnceForegroundMonitoringStops() throws Exception {
        PonyConnectivityPlugin connectivity = attach(true);
        connectivity.handleOnResume();
        assertTrue(requestsCachedArtworkOnly());
        connectivity.handleOnPause();
        assertFalse(requestsCachedArtworkOnly());
    }

    private boolean requestsCachedArtworkOnly() throws Exception {
        CompletableFuture<Boolean> cacheOnly = new CompletableFuture<>();
        PlaybackSession session = ReflectionHelpers.getField(service, "session");
        ReflectionHelpers.setField(session, "artworkClient", new OkHttpClient.Builder().addInterceptor(chain -> {
            cacheOnly.complete(chain.request().cacheControl().onlyIfCached());
            return new Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                    .code(404).message("Missing artwork").body(ResponseBody.create(new byte[0], null)).build();
        }).build());
        switchToSongWithArtwork();
        return await(cacheOnly);
    }

    private void switchToSongWithArtwork() throws Exception {
        JSONArray songs = new JSONArray(SONGS);
        songs.getJSONObject(0).getJSONObject("albumDetails").getJSONObject("album").put("artworkId", "cover");
        service.command(new JSONArray().put(new JSObject().put("action", "switchQueue").put("index", 0).put("play", false)
                .put("songs", songs)), null);
    }

    @Test
    public void reconnectLoadsMissingArtworkForTheCurrentSongOnce() throws Exception {
        startSongOffline();
        Player player = ReflectionHelpers.getField(service, "player");
        String mediaId = player.getCurrentMediaItem().mediaId;
        assertNull(player.getCurrentMediaItem().mediaMetadata.artworkData);
        attach(true);
        awaitArtwork();
        assertTrue(requests.isEmpty());

        attach(false);
        awaitArtwork();
        assertEquals(mediaId, player.getCurrentMediaItem().mediaId);
        assertArrayEquals(new byte[]{1}, player.getCurrentMediaItem().mediaMetadata.artworkData);
        attach(false);
        awaitArtwork();
        assertEquals(List.of(ARTWORK), requests);
    }

    private void startSongOffline() throws Exception {
        attach(true).handleOnResume();
        PlaybackSession session = ReflectionHelpers.getField(service, "session");
        OkHttpClient client = ReflectionHelpers.getField(session, "artworkClient");
        ReflectionHelpers.setField(session, "artworkClient", client.newBuilder().addInterceptor(chain -> {
            requests.add(chain.request().url().encodedPath());
            return new Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                    .code(200).message("OK").body(ResponseBody.create(new byte[]{1}, MediaType.get("image/png"))).build();
        }).build());
        switchToSongWithArtwork();
        awaitArtwork();
    }

    private void awaitArtwork() throws Exception {
        PlaybackSession session = ReflectionHelpers.getField(service, "session");
        OkHttpClient client = ReflectionHelpers.getField(session, "artworkClient");
        CompletableFuture<Void> idle = new CompletableFuture<>();
        client.dispatcher().setIdleCallback(() -> idle.complete(null));
        if (client.dispatcher().runningCallsCount() > 0) {
            await(idle);
        }
        shadowOf(Looper.getMainLooper()).idle();
    }

    @Test
    public void reconnectKeepsArtworkAlreadyLoadedFromDisk() throws Exception {
        try (PonyImageCache cache = new PonyImageCache(service, ORIGIN);
             ResponseBody image = cache.save(ARTWORK, null, ResponseBody.create(new byte[]{2}, MediaType.get("image/png")))) {
            assertNotNull(image);
        }
        startSongOffline();
        Player player = ReflectionHelpers.getField(service, "player");
        assertArrayEquals(new byte[]{2}, player.getCurrentMediaItem().mediaMetadata.artworkData);
        attach(false);
        awaitArtwork();
        assertTrue(requests.isEmpty());
        assertArrayEquals(new byte[]{2}, player.getCurrentMediaItem().mediaMetadata.artworkData);
    }

    @Test
    public void restoresOnceOnlineAndKeepsLiveQueueOffline() throws Exception {
        new PlaybackQueueState(List.of("a", "a"), null, -1, 0, "NORMAL").storeState(service, FILE);
        attach(true);
        assertTrue(requests.isEmpty());
        attach(false);
        attach(true);
        assertEquals(List.of("/api/library/songs/fetchByIds"), requests);
        assertEquals(2, snapshots.getLast().getJSONArray("queue").length());
    }

    @Test
    public void offlineAddAndPlayNextPreserveSelectionAndShuffleOrder() throws Exception {
        new PlaybackQueueState(List.of("c", "b", "d"), List.of("b", "c", "d"), 1, 15000, "SHUFFLE")
                .storeState(service, FILE);
        attach(true);
        service.command(new JSONArray().put(new JSObject().put("action", "addListToQueue")
                .put("songs", new JSONArray(SONGS))), null);
        assertEquals(List.of("c", "b", "d", "a"), readQueue().queueSongIds());
        service.command(new JSONArray().put(new JSObject().put("action", "playListNext")
                .put("songs", new JSONArray(SONGS))), null);
        service.clearSession();

        assertEquals(new PlaybackQueueState(List.of("c", "b", "a", "d", "a"), List.of("b", "c", "d"),
                1, 15000, "SHUFFLE"), readQueue());
        assertTrue(requests.isEmpty());
    }

    @Test
    public void playNextWithoutSelectionAppendsAndRestoresOnReconnect() throws Exception {
        new PlaybackQueueState(List.of("a", "removed"), null, -1, 0, "NORMAL").storeState(service, FILE);
        attach(true);
        service.command(new JSONArray().put(new JSObject().put("action", "playListNext")
                .put("songs", new JSONArray(SONGS))), null);
        assertEquals(List.of("a", "removed", "a"), readQueue().queueSongIds());
        assertTrue(requests.isEmpty());

        attach(false);
        assertEquals(List.of("/api/library/songs/fetchByIds"), requests);
        assertEquals(2, snapshots.getLast().getJSONArray("queue").length());
    }

    @Test
    public void newQueueSupersedesDeferredRestore() throws Exception {
        new PlaybackQueueState(List.of("old"), null, 0, 1000, "NORMAL").storeState(service, FILE);
        attach(true);
        service.command(new JSONArray().put(new JSObject().put("action", "switchQueue").put("index", 0).put("play", false)
                .put("songs", new JSONArray(SONGS))), null);
        assertEquals(List.of("a"), readQueue().queueSongIds());
        attach(false);
        assertTrue(requests.isEmpty());
        assertEquals("a", snapshots.getLast().getJSONArray("queue").getJSONObject(0)
                .getJSONObject("details").getJSONObject("song").getString("id"));
    }
}
