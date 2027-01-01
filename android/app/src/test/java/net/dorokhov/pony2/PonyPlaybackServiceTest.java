package net.dorokhov.pony2;

import android.os.Handler;
import android.os.Looper;
import android.util.AtomicFile;
import androidx.media3.common.util.UnstableApi;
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
        ReflectionHelpers.setField(session, "client", new OkHttpClient.Builder().addInterceptor(chain -> {
            requests.add(chain.request().url().encodedPath());
            return new Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                    .code(200).message("OK").body(ResponseBody.create(SONGS, MediaType.get("application/json"))).build();
        }).build());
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

    private void attach(boolean offline) throws Exception {
        CompletableFuture<Boolean> attached = new CompletableFuture<>();
        service.attach(listener, origin -> {
            assertEquals(ORIGIN, origin);
            return offline;
        }, attached::complete);
        assertTrue(await(attached));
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
