package net.dorokhov.pony2;

import android.content.Context;
import android.database.sqlite.SQLiteDatabase;
import android.os.Looper;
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
import okio.Okio;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 36)
public class PonyImageInterceptorTest {

    private static final HttpUrl ORIGIN = HttpUrl.get("https://pony.example.org/");
    private static final String SMALL = "/api/file/artwork/small/one";
    private static final String LARGE = "/api/file/artwork/large/one";
    private static final String EXTERNAL = "/api/file/externalImage/one";
    private static final String FIRST = "Wed, 01 Jan 2025 10:00:00 GMT";
    private static final String SECOND = "Thu, 02 Jan 2025 10:00:00 GMT";

    private final Context context = RuntimeEnvironment.getApplication();
    private final List<Request> requests = new ArrayList<>();
    private Consumer<Boolean> probeResult;
    private final PonyConnectivityPlugin connectivity = new PonyConnectivityPlugin(new PonyServerProbe(new OkHttpClient()) {
        @Override
        Call check(HttpUrl origin, Consumer<Boolean> result) {
            probeResult = result;
            return client.newCall(new Request.Builder().url(origin).build());
        }
    }) {
        @Override
        protected void notifyListeners(String event, JSObject data) {
        }
    };
    private final PonyImageCache cache = new PonyImageCache(context, ORIGIN);
    private final OkHttpClient client = new OkHttpClient.Builder()
            .addInterceptor(new PonyImageInterceptor(cache, connectivity))
            .addInterceptor(chain -> respond(chain.request())).build();
    private int code = 200;
    private String contentType = "image/png";
    private String data = "original";
    private @Nullable String modified = FIRST;
    private boolean truncated;
    private @Nullable InputStream stream;

    private Response respond(Request request) throws IOException {
        requests.add(request);
        if (code == 0) {
            throw new IOException("Disconnected");
        }
        Response.Builder response = new Response.Builder().request(request).protocol(Protocol.HTTP_1_1)
                .code(code).message("Image");
        if (code == 304) {
            return response.body(ResponseBody.create(new byte[0], null)).build();
        }
        if (modified != null) {
            response.header("Last-Modified", modified);
        }
        byte[] payload = data.getBytes(StandardCharsets.UTF_8);
        long length = payload.length + (truncated ? 1 : 0);
        return response.header("Content-Range", "bytes 0-" + (length - 1) + "/" + length)
                .body(ResponseBody.create(Okio.buffer(Okio.source(stream == null ? new ByteArrayInputStream(payload) : stream)),
                        MediaType.get(contentType), length)).build();
    }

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
    public void persistsBothSizesAndExternalImagesSeparatelyPerServer() throws Exception {
        for (String path : List.of(SMALL, LARGE, EXTERNAL)) {
            data = path;
            assertEquals(path, get(path, 200));
        }
        cache.close();
        try (PonyImageCache reopened = new PonyImageCache(context, HttpUrl.get("https://PONY.example.org:443"));
             PonyImageCache other = new PonyImageCache(context, HttpUrl.get("https://pony.example.org:8443"))) {
            for (String path : List.of(SMALL, LARGE, EXTERNAL)) {
                try (ResponseBody body = reopened.read(path)) {
                    assertEquals(path, body.string());
                }
                assertNull(other.read(path));
            }
        }
    }

    private String get(String path, int expectedCode) throws IOException {
        try (Response response = client.newCall(new Request.Builder().url(ORIGIN.resolve(path)).build()).execute()) {
            assertEquals(expectedCode, response.code());
            return response.body().string();
        }
    }

    @Test
    public void revalidatesAnExistingFileAndReplacesItUnderTheSameId() throws Exception {
        assertEquals("original", get(SMALL + "?apiKey=", 200));
        assertNull(requests.get(0).header("If-Modified-Since"));
        code = 304;
        assertEquals("original", get(SMALL, 200));
        assertEquals(FIRST, requests.get(1).header("If-Modified-Since"));
        code = 200;
        modified = SECOND;
        data = "regenerated";
        assertEquals(data, get(SMALL, 200));
        assertEquals(FIRST, requests.get(2).header("If-Modified-Since"));
        code = 304;
        assertEquals(data, get(SMALL + "?apiKey=", 200));
        assertEquals(SECOND, requests.get(3).header("If-Modified-Since"));
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        assertEquals(data, get(SMALL, 200));
        get(LARGE, 503);
        assertEquals(4, requests.size());
    }

    @Test
    public void aLateOlderCoverCannotReplaceTheNewerFileInAnotherSession() throws Exception {
        modified = SECOND;
        data = "new cover";
        get(LARGE, 200);
        try (PonyImageCache other = new PonyImageCache(context, ORIGIN);
             ResponseBody late = other.save(LARGE, FIRST, ResponseBody.create("old cover", MediaType.get("image/png")))) {
            assertEquals(data, late.string());
        }
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        assertEquals(data, get(LARGE, 200));
        assertEquals(SECOND, cache.lastModified(LARGE));
    }

    @Test
    public void webViewCachesExternalImagesLargerThanThePlayerLimit() throws Exception {
        data = "image".repeat(500_000);
        contentType = "application/octet-stream";
        assertEquals(data, get(EXTERNAL, 200));
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        try (Response response = client.newCall(new Request.Builder().url(ORIGIN.resolve(EXTERNAL)).build()).execute()) {
            assertEquals(contentType, response.header("Content-Type"));
            assertEquals(data.length(), response.body().contentLength());
            assertEquals(data, response.body().string());
        }
        assertEquals(1, requests.size());
    }

    @Test
    public void leavesTheFullImageIntactOnRangeAndServerErrors() throws Exception {
        get(LARGE, 200);
        code = 206;
        data = "part";
        Request range = new Request.Builder().url(ORIGIN.resolve(LARGE)).header("Range", "bytes=0-3").build();
        try (Response partial = client.newCall(range).execute()) {
            assertEquals(206, partial.code());
            assertEquals(data, partial.body().string());
            assertNull(requests.get(1).header("If-Modified-Since"));
        }
        for (int status : List.of(401, 403, 404, 500)) {
            code = status;
            get(LARGE, status);
            assertFalse(connectivity.isOffline(ORIGIN));
        }
        code = 200;
        contentType = "text/html";
        get(LARGE, 502);
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        assertEquals("original", get(LARGE, 200));
    }

    @Test
    public void loginPageAndRedirectCannotOverrideAPendingServerCheck() throws Exception {
        contentType = "text/html";
        data = "<html>Sign in</html>";
        get(SMALL, 502);
        code = 302;
        get(LARGE, 302);
        probeResult.accept(false);
        shadowOf(Looper.getMainLooper()).idle();
        assertTrue(connectivity.isOffline(ORIGIN));
        get(EXTERNAL, 503);
        assertEquals(2, requests.size());
    }

    @Test
    public void aRealServerErrorStillConfirmsReachability() throws Exception {
        code = 404;
        get(SMALL, 404);
        probeResult.accept(false);
        shadowOf(Looper.getMainLooper()).idle();
        assertFalse(connectivity.isOffline(ORIGIN));
    }

    @Test
    public void emptyImageDoesNotSwitchOtherRequestsToOfflineOrReplaceThePreviousImage() throws Exception {
        get(SMALL, 200);
        data = "";
        modified = SECOND;
        get(SMALL, 502);
        assertFalse(connectivity.isOffline(ORIGIN));
        data = "another image";
        assertEquals(data, get(EXTERNAL, 200));
        assertEquals(3, requests.size());
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        assertEquals("original", get(SMALL, 200));
        assertEquals(FIRST, cache.lastModified(SMALL));
    }

    @Test
    public void shortLocalFileAfterCompleteDownloadDoesNotMarkTheServerOffline() throws Exception {
        File directory = new PonyCacheDatabase(context, ORIGIN).directory();
        stream = new ByteArrayInputStream(data.getBytes(StandardCharsets.UTF_8)) {
            @Override
            public void close() throws IOException {
                // Simulate a short file after all declared bytes have arrived from the server.
                File[] files = directory.listFiles(file -> file.getName().startsWith("image-"));
                assertEquals(1, files.length);
                Files.write(files[0].toPath(), new byte[]{1});
            }
        };
        get(SMALL, 502);
        assertFalse(connectivity.isOffline(ORIGIN));
        assertNull(cache.read(SMALL));
        stream = null;
        assertEquals(data, get(SMALL, 200));
        assertEquals(2, requests.size());
    }

    @Test
    public void servesThePreviousImageOnAnInterruptedDownloadAndSkipsTheNextNetworkCall() throws Exception {
        get(EXTERNAL, 200);
        data = "partial";
        truncated = true;
        modified = SECOND;
        assertEquals("original", get(EXTERNAL, 200));
        assertTrue(connectivity.isOffline(ORIGIN));
        assertEquals("original", get(EXTERNAL, 200));
        assertEquals(FIRST, cache.lastModified(EXTERNAL));
        assertEquals(2, requests.size());
        connectivity.confirmReachable(ORIGIN);
        code = 0;
        get(SMALL, 503);
        assertTrue(connectivity.isOffline(ORIGIN));
    }

    @Test
    public void keepsFilesWithoutValidatorsAndDoesNotRevalidateMissingFiles() throws Exception {
        modified = null;
        get(SMALL, 200);
        modified = FIRST;
        get(SMALL, 200);
        assertNull(requests.get(1).header("If-Modified-Since"));
        File directory = new PonyCacheDatabase(context, ORIGIN).directory();
        File[] files = directory.listFiles(file -> file.getName().startsWith("image-"));
        assertEquals(1, files.length);
        assertTrue(files[0].delete());
        get(SMALL, 200);
        assertNull(requests.get(2).header("If-Modified-Since"));
    }

    @Test
    public void failedIndexWriteReturnsTheNetworkBodyAndPreservesTheOldFileAndValidator() throws Exception {
        get(EXTERNAL, 200);
        File directory = new PonyCacheDatabase(context, ORIGIN).directory();
        try (SQLiteDatabase db = SQLiteDatabase.openOrCreateDatabase(new File(directory, "cache.db"), null)) {
            db.execSQL("CREATE TRIGGER rejectImage AFTER INSERT ON images BEGIN SELECT RAISE(ABORT, 'full'); END");
        }
        modified = SECOND;
        data = "fresh";
        assertEquals(data, get(EXTERNAL, 200));
        assertFalse(connectivity.isOffline(ORIGIN));
        assertEquals(FIRST, cache.lastModified(EXTERNAL));
        connectivity.beginRequest(ORIGIN).reportUnreachable();
        assertEquals("original", get(EXTERNAL, 200));
        assertEquals(1, directory.listFiles(file -> file.getName().startsWith("image-")).length);
    }
}
