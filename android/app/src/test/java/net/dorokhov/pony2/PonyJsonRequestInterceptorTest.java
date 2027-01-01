package net.dorokhov.pony2;

import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import android.os.Looper;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import androidx.annotation.Nullable;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import okhttp3.Call;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Protocol;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import okio.Buffer;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import java.io.File;
import java.io.IOException;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.function.Consumer;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 36)
public class PonyJsonRequestInterceptorTest {

    private static final HttpUrl ORIGIN = HttpUrl.get("https://pony.example.org/");
    private static final String APP_ORIGIN = "https://localhost";
    private static final String ARTISTS = "/api/library/artists";
    private static final String GENRES = "/api/library/genres";
    private static final String ARTIST = "/api/library/artistSongs/artist-1";
    private static final String BY_ALBUM = "/api/library/artistSongs/byAlbum/";
    private static final String BIOGRAPHY = "/api/library/artistBiography/artist-1";
    private static final String STATISTICS = "/api/library/scanStatistics";
    private static final String SEARCH = "/api/library/search?query=";
    private static final String PLAYLISTS = "/api/playlists";
    private static final String LIKE = "/api/playlists/like";
    private static final String PLAYLIST = "/api/playlists/mix";
    private static final String HISTORY = "/api/history";
    private static final String INSTALLATION_STATUS = "/api/installation/status";
    private static final String USER = "/api/user";
    private static final List<String> CACHED_PATHS = List.of(INSTALLATION_STATUS, USER, ARTISTS, GENRES, PLAYLISTS,
            LIKE, PLAYLIST, HISTORY, ARTIST, BY_ALBUM + "album-1", BIOGRAPHY, STATISTICS, SEARCH + "jazz");
    private static final String INSTALLED = "{\"installed\":true}";
    private static final String PROFILE = "{\"id\":\"user\",\"name\":\"User\"}";
    private static final String URL = ORIGIN.resolve(ARTISTS).toString();
    private static final Map<String, String> HEADERS = Map.of("Origin", APP_ORIGIN, "authorization", "Bearer test-token");
    private static final String ORIGINAL = "[{\"artist\":{\"id\":\"1\",\"name\":\"Artist\",\"genres\":[]}}]";
    private static final String DISCOGRAPHY = """
            {"artist":{"artist":{"id":"artist-1"}},"albumSongs":[
              {"album":{"album":{"id":"album-1"}},"songs":[]},
              {"album":{"album":{"id":"album-2"}},"songs":[]}]}
            """;
    private static final Map<String, String> LIBRARY_LISTS = Map.of(
            ARTISTS, ORIGINAL,
            GENRES, "[{\"name\":\"Jazz\"}]",
            PLAYLISTS, "[{\"id\":\"mix\"}]",
            LIKE, "{\"playlist\":{\"id\":\"liked\"},\"songs\":[]}",
            PLAYLIST, "{\"playlist\":{\"id\":\"mix\"},\"songs\":[]}",
            HISTORY, "{\"statistics\":{\"totalCount\":0},\"songs\":[]}");
    private static final String LARGE = ORIGINAL.replace("Artist", "Artist".repeat(200));
    private int requests;
    private String expectedPath = ARTISTS;
    private int status = 200;
    private String body = ORIGINAL;
    private String contentType = "application/json";
    private boolean truncated;
    private String newerResponse;
    private Runnable beforeResponse;
    private final PonyJsonCache cache = new PonyJsonCache(RuntimeEnvironment.getApplication(), ORIGIN);
    private final OkHttpClient client = new OkHttpClient.Builder().addInterceptor(chain -> {
        requests++;
        assertEquals("GET", chain.request().method());
        assertEquals(ORIGIN.resolve(expectedPath), chain.request().url());
        assertEquals("Bearer test-token", chain.request().header("Authorization"));
        if (status == 0) {
            throw new SocketTimeoutException();
        }
        Buffer payload = new Buffer().writeUtf8(body);
        Response response = new Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                .code(status).message("Test response")
                .body(ResponseBody.create(payload, MediaType.get(contentType), payload.size() + (truncated ? 1 : 0))).build();
        if (newerResponse != null) {
            body = newerResponse;
            newerResponse = null;
            assertEquals(body, getArtists(200));
        }
        if (beforeResponse != null) {
            beforeResponse.run();
        }
        return response;
    }).build();
    private final PonyConnectivityPlugin connectivity = new PonyConnectivityPlugin(new PonyServerProbe(client) {
        @Override
        Call check(HttpUrl origin, Consumer<Boolean> result) {
            return client.newCall(new Request.Builder().url(origin).build());
        }
    }) {
        @Override
        protected void notifyListeners(String event, JSObject data) {
        }
    };
    private final PonyApiSession session = new PonyApiSession(client, ORIGIN, "user", "test-token", cache);

    @Before
    public void start() {
        connectivity.configure(new PluginCall(null, "PonyConnectivity", "1", "configure",
                new JSObject().put("origin", ORIGIN.toString())) {
            @Override
            public void resolve(JSObject data) {
            }
        });
        shadowOf(Looper.getMainLooper()).idle();
        connectivity.handleOnResume();
    }

    @After
    public void stop() {
        connectivity.handleOnPause();
        cache.close();
    }

    @Test
    public void handlesPreflightWithoutCredentialsOrNetworkEvenWhenOffline() {
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        shadowOf(Looper.getMainLooper()).idle();
        for (String path : CACHED_PATHS) {
            WebResourceResponse response = intercept("OPTIONS", ORIGIN.resolve(path).toString(), Map.of(
                    "origin", APP_ORIGIN, "access-control-request-method", "GET",
                    "Access-Control-Request-Headers", "authorization,content-type"));
            assertNotNull(response);
            assertEquals(204, response.getStatusCode());
            assertEquals(APP_ORIGIN, response.getResponseHeaders().get("Access-Control-Allow-Origin"));
            assertEquals("GET", response.getResponseHeaders().get("Access-Control-Allow-Methods"));
            assertEquals("Authorization, Content-Type", response.getResponseHeaders().get("Access-Control-Allow-Headers"));
        }
        assertTrue(connectivity.beginRequest(ORIGIN).shouldUseCache());
        assertEquals(0, requests);
    }

    private WebResourceResponse intercept(String method, String url, Map<String, String> headers) {
        return intercept(session, method, url, headers);
    }

    private WebResourceResponse intercept(@Nullable PonyApiSession owner, String method, String url, Map<String, String> headers) {
        return PonyJsonRequestInterceptor.intercept(new WebResourceRequest() {
            @Override
            public Uri getUrl() {
                return Uri.parse(url);
            }

            @Override
            public boolean isForMainFrame() {
                return false;
            }

            @Override
            public boolean isRedirect() {
                return false;
            }

            @Override
            public boolean hasGesture() {
                return false;
            }

            @Override
            public String getMethod() {
                return method;
            }

            @Override
            public Map<String, String> getRequestHeaders() {
                return headers;
            }
        }, owner, connectivity, APP_ORIGIN);
    }

    @Test
    public void leavesOtherOriginsPathsAndMethodsToWebView() {
        for (String url : new String[]{APP_ORIGIN + ARTISTS, "http://pony.example.org" + ARTISTS,
                "https://other.example.org" + ARTISTS, "https://pony.example.org:8443" + ARTISTS,
                "https://user@pony.example.org" + ARTISTS, URL + "?extra=1", URL + "/", ORIGIN + "api/playlists/mix/songs",
                ORIGIN + "api/library/artistSongs/byAlbum/album-1/extra", ORIGIN + "api/library/artistSongs/a%2Fb",
                ORIGIN + "api/library/search", ORIGIN + "api/library/search?query=a&query=b", ORIGIN + "api/history/song"}) {
            assertNull(intercept("GET", url, HEADERS));
            assertNull(intercept("OPTIONS", url, Map.of("Origin", APP_ORIGIN, "Access-Control-Request-Method", "GET")));
        }
        assertNull(intercept("POST", URL, HEADERS));
        assertNull(intercept("OPTIONS", URL, Map.of("Origin", APP_ORIGIN, "Access-Control-Request-Method", "POST")));
        assertNull(intercept("OPTIONS", URL, Map.of("Origin", "https://other.example.org", "Access-Control-Request-Method", "GET")));
        assertNull(intercept("GET", URL, Map.of("Origin", "https://other.example.org", "Authorization", "Bearer test-token")));
        assertNull(intercept("GET", URL, Map.of("Authorization", "Bearer test-token")));
        assertEquals(0, requests);
    }

    @Test
    public void checksTheTokenEvenWhenTheListIsCachedAndPreflightIsSkipped() throws Exception {
        assertEquals(200, intercept("GET", "https://PONY.example.org:443" + ARTISTS, HEADERS).getStatusCode());
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        shadowOf(Looper.getMainLooper()).idle();
        assertEquals(401, intercept("GET", URL, Map.of("Origin", APP_ORIGIN)).getStatusCode());
        WebResourceResponse response = intercept("GET", URL, Map.of("Origin", APP_ORIGIN, "Authorization", "Bearer old"));
        assertEquals(401, response.getStatusCode());
        assertEquals(APP_ORIGIN, response.getResponseHeaders().get("Access-Control-Allow-Origin"));
        assertEquals(ORIGINAL, getArtists(200));
        assertEquals(1, requests);
    }

    @Test
    public void refreshesOnlineAndFallsBackToTheLastResponse() throws Exception {
        assertEquals(ORIGINAL, getArtists(200));
        body = "[]";
        assertEquals("[]", getArtists(200));
        status = 0;
        assertEquals("[]", getArtists(200));
        assertTrue(connectivity.beginRequest(ORIGIN).shouldUseCache());
        assertEquals("[]", getArtists(200));
        assertEquals(3, requests);
    }

    private String getArtists(int expectedStatus) throws IOException {
        return getJson(ARTISTS, expectedStatus);
    }

    private String getJson(String path, int expectedStatus) throws IOException {
        expectedPath = path;
        WebResourceResponse response = intercept("GET", ORIGIN.resolve(path).toString(), HEADERS);
        shadowOf(Looper.getMainLooper()).idle();
        assertNotNull(response);
        assertEquals(expectedStatus, response.getStatusCode());
        assertEquals(APP_ORIGIN, response.getResponseHeaders().get("Access-Control-Allow-Origin"));
        assertEquals("no-store", response.getResponseHeaders().get("Cache-Control"));
        assertEquals("application/json", response.getMimeType());
        return new String(response.getData().readAllBytes(), StandardCharsets.UTF_8);
    }

    @Test
    public void checksCachedRequestOriginPathAndToken() {
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        for (String path : CACHED_PATHS) {
            String url = ORIGIN.resolve(path).toString();
            assertNull(intercept(null, "GET", url, HEADERS));
            assertNull(intercept("GET", "https://other.example.org" + path, HEADERS));
            assertNull(intercept("GET", url + (path.contains("?") ? "&" : "?") + "extra=1", HEADERS));
            if (!path.contains("?")) {
                assertNull(intercept("GET", url + "/", HEADERS));
            }
            assertNull(intercept("PUT", url, HEADERS));
            assertEquals(401, intercept("GET", url, Map.of("Origin", APP_ORIGIN, "Authorization", "Bearer old")).getStatusCode());
        }
        Map<String, String> anonymous = Map.of("Origin", APP_ORIGIN);
        assertNull(intercept("GET", ORIGIN.resolve(INSTALLATION_STATUS).toString(), anonymous));
        assertEquals(401, intercept("GET", ORIGIN.resolve(USER).toString(), anonymous).getStatusCode());
        assertEquals(0, requests);
    }

    @Test
    public void restoresLatestLibraryListsOffline() throws Exception {
        body = "[]";
        assertEquals(body, getJson(GENRES, 200));
        loadLibraryLists();
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        for (Map.Entry<String, String> entry : LIBRARY_LISTS.entrySet()) {
            assertEquals(entry.getValue(), getJson(entry.getKey(), 200));
        }
        assertEquals(1 + LIBRARY_LISTS.size(), requests);
    }

    private void loadLibraryLists() throws IOException {
        for (Map.Entry<String, String> entry : LIBRARY_LISTS.entrySet()) {
            body = entry.getValue();
            assertEquals(body, getJson(entry.getKey(), 200));
        }
    }

    @Test
    public void sharesArtistsAndGenresButNotPlaylistsOrHistory() throws Exception {
        loadLibraryLists();
        session.close(Runnable::run);
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        try (PonyJsonCache reopened = new PonyJsonCache(RuntimeEnvironment.getApplication(), ORIGIN)) {
            PonyApiSession other = new PonyApiSession(client, ORIGIN, "other", "other-token", reopened);
            Map<String, String> headers = Map.of("Origin", APP_ORIGIN, "Authorization", "Bearer other-token");
            for (String path : List.of(ARTISTS, GENRES)) {
                assertEquals(200, intercept(other, "GET", ORIGIN.resolve(path).toString(), headers).getStatusCode());
            }
            for (String path : List.of(PLAYLISTS, LIKE, PLAYLIST, HISTORY)) {
                assertEquals(503, intercept(other, "GET", ORIGIN.resolve(path).toString(), headers).getStatusCode());
            }
        }
        assertEquals(LIBRARY_LISTS.size(), requests);
    }

    @Test
    public void sharesDiscographyBetweenArtistAndAllAlbumsAndDropsOldLinks() throws Exception {
        body = DISCOGRAPHY;
        assertEquals(body, getJson(BY_ALBUM + "album-1", 200));
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        assertEquals(body, getJson(ARTIST, 200));
        assertEquals(body, getJson(BY_ALBUM + "album-2", 200));
        getJson("/api/library/artistSongs/unknown", 503);

        connectivity.confirmReachable(ORIGIN);
        body = DISCOGRAPHY.replace("album-2", "album-3");
        assertEquals(body, getJson(ARTIST, 200));
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        assertEquals(body, getJson(BY_ALBUM + "album-1", 200));
        assertEquals(body, getJson(BY_ALBUM + "album-3", 200));
        getJson(BY_ALBUM + "album-2", 503);
        assertEquals(2, requests);
    }

    @Test
    public void cachesMissingBiographyTextAndAbsentStatisticsAsSuccessfulResponses() throws Exception {
        String biography = "{\"artist\":{\"artist\":{\"id\":\"artist-1\"}},\"links\":[],\"similarArtists\":[]}";
        body = biography;
        getJson(BIOGRAPHY, 200);
        body = "{\"present\":false}";
        getJson(STATISTICS, 200);
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        assertEquals(biography, getJson(BIOGRAPHY, 200));
        assertEquals(body, getJson(STATISTICS, 200));
        getJson("/api/library/artistBiography/unknown", 503);
        assertEquals(2, requests);
    }

    @Test
    public void sendsEncodedSearchAndCachesByExactQueryValue() throws Exception {
        String query = Uri.encode("Кино & Jazz+");
        body = "{\"songs\":[{\"id\":\"first\"}]}";
        String first = getJson(SEARCH + query, 200);
        body = "{\"songs\":[]}";
        getJson(SEARCH + "jazz", 200);
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        assertEquals(first, getJson(SEARCH + query.replace("%20", "+"), 200));
        assertEquals(body, getJson(SEARCH + "jazz", 200));
        getJson(SEARCH + "new", 503);
        assertEquals(2, requests);
    }

    @Test
    public void readsSignInDataOfflineWithoutStartupRequests() throws Exception {
        PonyJsonRequestInterceptor.seedCache(session, new JSONObject(PROFILE), new JSONObject(INSTALLED));
        connectivity.beginRequest(ORIGIN).reportUnreachable();

        assertEquals(INSTALLED, getJson(INSTALLATION_STATUS, 200));
        assertEquals(PROFILE, getJson(USER, 200));
        assertEquals(0, requests);
    }

    @Test
    public void restoresStatusAndProfileAfterNetworkFailure() throws Exception {
        body = INSTALLED;
        assertEquals(INSTALLED, getJson(INSTALLATION_STATUS, 200));
        body = PROFILE;
        assertEquals(PROFILE, getJson(USER, 200));
        status = 0;
        assertEquals(INSTALLED, getJson(INSTALLATION_STATUS, 200));
        assertEquals(PROFILE, getJson(USER, 200));
        assertEquals(3, requests);
    }

    @Test
    public void sharesInstallationStatusButKeepsProfilesSeparateAcrossSessions() throws Exception {
        body = INSTALLED;
        getJson(INSTALLATION_STATUS, 200);
        body = PROFILE;
        getJson(USER, 200);
        session.close(Runnable::run);
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        try (PonyJsonCache reopened = new PonyJsonCache(RuntimeEnvironment.getApplication(), ORIGIN)) {
            PonyApiSession other = new PonyApiSession(client, ORIGIN, "other", "other-token", reopened);
            Map<String, String> headers = Map.of("Origin", APP_ORIGIN, "Authorization", "Bearer other-token");
            WebResourceResponse installation = intercept(other, "GET", ORIGIN.resolve(INSTALLATION_STATUS).toString(), headers);
            assertEquals(200, installation.getStatusCode());
            assertEquals(INSTALLED, new String(installation.getData().readAllBytes(), StandardCharsets.UTF_8));
            WebResourceResponse profile = intercept(other, "GET", ORIGIN.resolve(USER).toString(), headers);
            assertEquals(503, profile.getStatusCode());
            assertEquals("OFFLINE_CACHE_MISS", new JSONObject(new String(profile.getData().readAllBytes(),
                    StandardCharsets.UTF_8)).getString("code"));
            assertEquals(401, intercept(other, "GET", ORIGIN.resolve(USER).toString(), HEADERS).getStatusCode());
        }
        assertEquals(2, requests);
    }

    @Test
    public void neverServesOrOverwritesTheSavedProfileWithAnotherIdentity() throws Exception {
        body = PROFILE;
        assertEquals(PROFILE, getJson(USER, 200));
        body = "{\"id\":\"other\"}";
        String url = ORIGIN.resolve(USER).toString();
        assertEquals(401, intercept("GET", url, HEADERS).getStatusCode());
        body = "{}";
        assertEquals(502, intercept("GET", url, HEADERS).getStatusCode());
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        assertEquals(PROFILE, getJson(USER, 200));
        try (PonyJsonCache.Request cached = cache.request("user", USER)) {
            cached.save("{\"id\":\"other\"}".getBytes(StandardCharsets.UTF_8));
        }
        assertEquals(401, intercept("GET", url, HEADERS).getStatusCode());
        assertEquals(3, requests);
    }

    @Test
    public void forwardsARejectedProfileRequestEvenWhenTheProfileIsCached() throws Exception {
        body = PROFILE;
        getJson(USER, 200);
        status = 401;
        body = "{\"code\":\"AUTHENTICATION_FAILED\"}";
        assertEquals(body, getJson(USER, 401));
        assertFalse(connectivity.beginRequest(ORIGIN).shouldUseCache());
        assertEquals(2, requests);
    }

    @Test
    public void closingSessionBlocksPendingAndCachedProfile() throws Exception {
        body = PROFILE;
        getJson(USER, 200);
        beforeResponse = () -> session.close(Runnable::run);
        String url = ORIGIN.resolve(USER).toString();
        assertEquals(401, intercept("GET", url, HEADERS).getStatusCode());
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        assertEquals(401, intercept("GET", url, HEADERS).getStatusCode());
        assertEquals(2, requests);
    }

    @Test
    public void readsCacheBeforeMainThreadProcessesTimeout() throws Exception {
        assertEquals(ORIGINAL, getArtists(200));
        status = 0;
        CompletableFuture.runAsync(() -> {
            assertEquals(200, intercept("GET", URL, HEADERS).getStatusCode());
            assertEquals(200, intercept("GET", URL, HEADERS).getStatusCode());
        }).join();
        assertEquals(2, requests);
        shadowOf(Looper.getMainLooper()).idle();
        assertTrue(connectivity.beginRequest(ORIGIN).shouldUseCache());
    }

    @Test
    public void firstRequestAfterSuccessfulLoginSkipsTheEmptyOfflineCache() throws Exception {
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        shadowOf(Looper.getMainLooper()).idle();
        assertTrue(connectivity.beginRequest(ORIGIN).shouldUseCache());
        connectivity.confirmReachable(ORIGIN);
        assertEquals(ORIGINAL, getArtists(200));
        assertEquals(1, requests);
    }

    @Test
    public void aLateResponseReturnsTheNewerListToWebViewAndKeepsItOnDisk() throws Exception {
        newerResponse = "[]";
        assertEquals("[]", getArtists(200));
        assertEquals(2, requests);
        status = 0;
        assertEquals("[]", getArtists(200));
    }

    @Test
    public void returnsFreshDataEvenIfSQLiteRefusesTheUpdate() throws Exception {
        assertEquals(ORIGINAL, getArtists(200));
        rejectLargeUpdates();
        body = LARGE;
        assertEquals(LARGE, getArtists(200));
        assertFalse(connectivity.beginRequest(ORIGIN).shouldUseCache());
        status = 0;
        assertEquals(ORIGINAL, getArtists(200));
    }

    private void rejectLargeUpdates() {
        File directory = new File(RuntimeEnvironment.getApplication().getFilesDir(), "offline");
        File[] servers = directory.listFiles();
        assertNotNull(servers);
        assertEquals(1, servers.length);
        try (SQLiteDatabase database = SQLiteDatabase.openOrCreateDatabase(new File(servers[0], "cache.db"), null)) {
            database.execSQL("""
                    CREATE TRIGGER rejectUpdate BEFORE INSERT ON responses
                    WHEN length(NEW.body) > 1024 BEGIN SELECT RAISE(ABORT, 'full'); END
                    """);
        }
    }

    @Test
    public void aLateResponseCannotReplaceTheNewerResultEvenIfItsWriteFailed() throws Exception {
        assertEquals(ORIGINAL, getArtists(200));
        rejectLargeUpdates();
        body = "[]";
        newerResponse = LARGE;
        assertEquals(LARGE, getArtists(200));
        assertEquals(3, requests);
        status = 0;
        assertEquals(ORIGINAL, getArtists(200));
    }

    @Test
    public void reportsAMissWithoutRequestingAnOfflineServer() throws Exception {
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        shadowOf(Looper.getMainLooper()).idle();
        assertEquals("OFFLINE_CACHE_MISS", new JSONObject(getArtists(503)).getString("code"));
        assertEquals(0, requests);
    }

    @Test
    public void passesHttpErrorsThroughWithoutLosingTheCache() throws Exception {
        assertEquals(ORIGINAL, getArtists(200));
        body = "{\"code\":\"error\"}";
        for (int code : new int[]{401, 403, 500}) {
            status = code;
            assertEquals(body, getArtists(code));
            assertFalse(connectivity.beginRequest(ORIGIN).shouldUseCache());
        }
        status = 0;
        assertEquals(ORIGINAL, getArtists(200));
    }

    @Test
    public void passesThroughAndCachesJsonBodiesWithoutParsingThem() throws Exception {
        contentType = "application/json; charset=utf-8";
        body = " {\"name\":\"A\\qB\"} \n";
        assertEquals(body, getArtists(200));
        status = 0;
        assertEquals(body, getArtists(200));
    }

    @Test
    public void returnsAnEmptyResponseBodyUnchangedFromDisk() throws Exception {
        assertEquals(ORIGINAL, getArtists(200));
        body = "";
        assertEquals("", getArtists(200));
        status = 0;
        assertEquals("", getArtists(200));
    }

    @Test
    public void keepsCacheOnPartialContentAndWrongMediaType() throws Exception {
        assertEquals(ORIGINAL, getArtists(200));
        body = "[]";
        status = 206;
        assertEquals(502, intercept("GET", URL, HEADERS).getStatusCode());
        status = 200;
        contentType = "text/html";
        WebResourceResponse response = intercept("GET", URL, HEADERS);
        assertEquals(502, response.getStatusCode());
        assertEquals(APP_ORIGIN, response.getResponseHeaders().get("Access-Control-Allow-Origin"));
        assertFalse(connectivity.beginRequest(ORIGIN).shouldUseCache());
        status = 0;
        assertEquals(ORIGINAL, getArtists(200));
    }

    @Test
    public void keepsTheLastCompleteResponseWhenTheBodyIsShorterThanDeclared() throws Exception {
        assertEquals(ORIGINAL, getArtists(200));
        body = "[]";
        truncated = true;
        assertEquals(ORIGINAL, getArtists(200));
        assertTrue(connectivity.beginRequest(ORIGIN).shouldUseCache());
        assertEquals(ORIGINAL, getArtists(200));
        assertEquals(2, requests);
    }
}
