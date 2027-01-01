package net.dorokhov.pony2;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import androidx.media3.common.util.UnstableApi;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Protocol;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.util.ReflectionHelpers;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.junit.Assert.*;

@UnstableApi
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 36)
public class PlaybackSessionTest {

    private static final HttpUrl ORIGIN = HttpUrl.get("https://pony.example.org/");
    private static final String ENTRY = """
            {"id":"play","creationDate":"2026-01-02T12:00:00","song":{"song":{"id":"track"}}}
            """;

    private final Context context = RuntimeEnvironment.getApplication();
    private final PonyJsonCache cache = new PonyJsonCache(context, ORIGIN);
    private final PlaybackSession session = new PlaybackSession(context, new Handler(Looper.getMainLooper()),
            new PonySessionStore.Credentials(ORIGIN, "alice", "token"));

    @After
    public void stop() {
        session.close();
        cache.close();
    }

    @Test
    public void mergesDistinctPlaysInServerOrderAndCountsEachEntryOnce() throws Exception {
        saveHistory("alice", new JSONArray("""
                [{"id":"later","creationDate":"2026-01-03T12:00:00","song":{"song":{"id":"track"}}},
                 {"id":"earlier","creationDate":"2026-01-01T12:00:00","song":{"song":{"id":"track"}}}]
                """), 2);
        post(200, ENTRY);
        post(200, ENTRY);

        JSONObject history = new JSONObject(new String(readHistory("alice"), StandardCharsets.UTF_8));
        JSONArray songs = history.getJSONArray("songs");
        assertEquals(3, history.getJSONObject("statistics").getLong("totalCount"));
        assertEquals(3, songs.length());
        assertEquals("later", songs.getJSONObject(0).getString("id"));
        assertEquals("play", songs.getJSONObject(1).getString("id"));
        assertEquals("track", songs.getJSONObject(1).getJSONObject("song").getJSONObject("song").getString("id"));
        assertEquals("earlier", songs.getJSONObject(2).getString("id"));
    }

    private void saveHistory(String userId, JSONArray songs, int totalCount) throws Exception {
        JSONObject history = new JSONObject().put("songs", songs)
                .put("statistics", new JSONObject().put("totalCount", totalCount));
        try (PonyJsonCache.Request request = cache.request(userId, "/api/history")) {
            request.save(history.toString().getBytes(StandardCharsets.UTF_8));
        }
    }

    private void post(int status, String body) throws InterruptedException {
        CountDownLatch done = new CountDownLatch(1);
        List<String> requests = new ArrayList<>();
        OkHttpClient client = new OkHttpClient.Builder().addInterceptor(chain -> {
            requests.add(chain.request().method() + " " + chain.request().url());
            return new Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                    .code(status).message("Test response")
                    .body(ResponseBody.create(body, MediaType.get("application/json"))).build();
        }).build();
        client.dispatcher().setIdleCallback(done::countDown);
        ReflectionHelpers.setField(session, "historyClient", client);
        session.addSongToHistory("track");
        assertTrue(done.await(5, TimeUnit.SECONDS));
        assertEquals(List.of("POST https://pony.example.org/api/history/track"), requests);
    }

    private byte[] readHistory(String userId) {
        try (PonyJsonCache.Request request = cache.request(userId, "/api/history")) {
            return request.read();
        }
    }

    @Test
    public void trimsOnlyTheOldestEntryAndKeepsLifetimeCount() throws Exception {
        JSONArray songs = new JSONArray();
        for (int i = 0; i < 300; i++) {
            songs.put(new JSONObject().put("id", "old" + i).put("creationDate", "2026-01-01T12:00:00"));
        }
        saveHistory("alice", songs, 400);
        post(200, ENTRY);

        JSONObject history = new JSONObject(new String(readHistory("alice"), StandardCharsets.UTF_8));
        assertEquals(401, history.getJSONObject("statistics").getLong("totalCount"));
        assertEquals(300, history.getJSONArray("songs").length());
        assertEquals("play", history.getJSONArray("songs").getJSONObject(0).getString("id"));
        assertEquals("old298", history.getJSONArray("songs").getJSONObject(299).getString("id"));
    }

    @Test
    public void neverCreatesPartialHistoryOrChangesAnotherUsersHistory() throws Exception {
        saveHistory("bob", new JSONArray(), 0);
        byte[] before = readHistory("bob");
        post(200, ENTRY);
        assertNull(readHistory("alice"));
        assertArrayEquals(before, readHistory("bob"));
    }

    @Test
    public void preservesHistoryOnServerErrorOrIncompleteResponse() throws Exception {
        saveHistory("alice", new JSONArray(), 0);
        byte[] before = readHistory("alice");
        post(500, ENTRY);
        post(200, "{");
        assertArrayEquals(before, readHistory("alice"));
    }
}
