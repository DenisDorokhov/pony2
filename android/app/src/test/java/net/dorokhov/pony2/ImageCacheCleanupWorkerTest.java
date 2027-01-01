package net.dorokhov.pony2;

import android.content.Context;
import androidx.work.ListenableWorker;
import androidx.work.NetworkType;
import androidx.work.WorkInfo;
import androidx.work.WorkManager;
import androidx.work.testing.TestWorkerBuilder;
import androidx.work.testing.WorkManagerTestInitHelper;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Protocol;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.util.ReflectionHelpers;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 36)
public class ImageCacheCleanupWorkerTest {

    private static final HttpUrl ORIGIN = HttpUrl.get("https://pony.example.org:8443/");
    private static final PonySessionStore.Credentials SESSION = new PonySessionStore.Credentials(ORIGIN, "alice", "token");
    private static final String COVER = "/api/file/artwork/large/cover";
    private static final String EMPTY = """
            {"artworkIds":[],"externalImageIds":[]}
            """;

    private final Context context = RuntimeEnvironment.getApplication();
    private final PonySessionStore sessions = new PonySessionStore(context);
    private final PonyImageCache cache = new PonyImageCache(context, ORIGIN);
    private final List<Request> requests = new ArrayList<>();
    private File orphan;
    private Runnable duringRequest = () -> {};
    private String contentType = "application/json";

    @Before
    public void start() throws IOException {
        assertTrue(sessions.save(SESSION));
        try (ResponseBody saved = cache.save(COVER, null, ResponseBody.create("cover", MediaType.get("image/png")))) {
            assertNotNull(saved);
        }
        orphan = File.createTempFile("image-", ".bin", new PonyCacheDatabase(context, ORIGIN).directory());
    }

    @After
    public void close() {
        cache.close();
    }

    @Test
    public void readsBothListsDirectlyFromTheActiveServerWithoutWebView() throws IOException {
        runCleanup(200, """
                {"externalImageIds":["cover"],"artworkIds":["other"]}
                """);
        assertEquals(1, requests.size());
        assertEquals("GET", requests.getFirst().method());
        assertEquals(ORIGIN.resolve("/api/library/imageIds"), requests.getFirst().url());
        assertEquals("Bearer token", requests.getFirst().header("Authorization"));
        assertTrue(requests.getFirst().cacheControl().noCache());
        assertTrue(requests.getFirst().cacheControl().noStore());
        assertTrue(cache.snapshot().isEmpty());
        assertFalse(orphan.exists());
        runCleanup(200, EMPTY);
        assertEquals(1, requests.size());
    }

    private void runCleanup(int status, String body) {
        ImageCacheCleanupWorker worker = TestWorkerBuilder.from(context, ImageCacheCleanupWorker.class, Runnable::run).build();
        OkHttpClient client = ReflectionHelpers.getField(worker, "client");
        assertFalse(client.followRedirects());
        ReflectionHelpers.setField(worker, "client", client.newBuilder().addInterceptor(chain -> {
            requests.add(chain.request());
            duringRequest.run();
            if (status == 0) {
                throw new IOException("Disconnected");
            }
            return new Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                    .code(status).message("Snapshot").body(ResponseBody.create(body, MediaType.get(contentType))).build();
        }).build());
        assertEquals(ListenableWorker.Result.success(), worker.doWork());
    }

    @Test
    public void requiresTwoCompleteArraysBeforeRemovingEvenOrphanFiles() throws IOException {
        for (String invalid : List.of("", "{}", "[]", "{\"artworkIds\":[]}", "{\"externalImageIds\":[]}",
                "{\"artworkIds\":null,\"externalImageIds\":[]}", "{\"artworkIds\":[1],\"externalImageIds\":[]}",
                "{\"artworkIds\":[],\"externalImageIds\":[\"\"]}", "{\"artworkIds\":[],\"externalImageIds\":[",
                "{\"artworkIds\":[\"cover\"],\"artworkIds\":[],\"externalImageIds\":[]}", EMPTY + "{}")) {
            runCleanup(200, invalid);
            assertCacheIntact();
        }
        runCleanup(200, EMPTY);
        assertTrue(cache.snapshot().isEmpty());
        assertFalse(orphan.exists());
    }

    private void assertCacheIntact() throws IOException {
        try (ResponseBody image = cache.read(COVER)) {
            assertNotNull(image);
            assertEquals("cover", image.string());
        }
        assertTrue(orphan.exists());
    }

    @Test
    public void skipsOfflineUnsupportedAndBusyServers() throws IOException {
        for (int status : List.of(0, 206, 302, 304, 401, 403, 404, 500, 503)) {
            runCleanup(status, EMPTY);
            assertCacheIntact();
        }
        contentType = "text/html";
        runCleanup(200, EMPTY);
        assertCacheIntact();
        assertEquals(SESSION, sessions.load());
    }

    @Test
    public void skipsSignOutAndSessionChangesDuringTheRequest() throws IOException {
        duringRequest = () -> assertTrue(sessions.delete());
        runCleanup(200, EMPTY);
        runCleanup(200, EMPTY);
        assertEquals(1, requests.size());
        assertCacheIntact();

        for (PonySessionStore.Credentials replacement : List.of(
                new PonySessionStore.Credentials(HttpUrl.get("https://other.example.org/"), "alice", "token"),
                new PonySessionStore.Credentials(ORIGIN, "bob", "new-token"))) {
            assertTrue(sessions.save(SESSION));
            duringRequest = () -> assertTrue(sessions.save(replacement));
            runCleanup(200, EMPTY);
            assertCacheIntact();
        }
        assertEquals(3, requests.size());
    }

    @Test
    public void repeatedStartupKeepsOneDelayedDailyJobRequiringNetwork() throws Exception {
        WorkManagerTestInitHelper.initializeTestWorkManager(context);
        try {
            ImageCacheCleanupWorker.schedule(context);
            WorkInfo first = scheduledJob();
            ImageCacheCleanupWorker.schedule(context);
            assertEquals(first.getId(), scheduledJob().getId());
            assertEquals(WorkInfo.State.ENQUEUED, first.getState());
            assertEquals(0, first.getRunAttemptCount());
            assertEquals(TimeUnit.HOURS.toMillis(24), first.getInitialDelayMillis());
            assertEquals(TimeUnit.HOURS.toMillis(24), first.getPeriodicityInfo().getRepeatIntervalMillis());
            assertEquals(NetworkType.CONNECTED, first.getConstraints().getRequiredNetworkType());
            assertCacheIntact();
        } finally {
            WorkManagerTestInitHelper.closeWorkDatabase();
        }
    }

    private WorkInfo scheduledJob() throws Exception {
        List<WorkInfo> jobs = WorkManager.getInstance(context)
                .getWorkInfosForUniqueWork(ImageCacheCleanupWorker.WORK_NAME).get(5, TimeUnit.SECONDS);
        assertEquals(1, jobs.size());
        return jobs.getFirst();
    }
}
