package net.dorokhov.pony2;

import okhttp3.Call;
import okhttp3.HttpUrl;
import okhttp3.Interceptor;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Protocol;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 36)
public class PonyServerProbeTest {

    private static final HttpUrl ORIGIN = HttpUrl.get("http://192.168.1.10:8080/");

    @Test
    public void checksTheSelectedLanServerWithoutCredentialsOrCache() throws Exception {
        PonyServerProbe probe = new PonyServerProbe(new OkHttpClient.Builder()
                .addInterceptor(reply(200, "{\"installed\":true}")).build());
        CompletableFuture<Boolean> result = new CompletableFuture<>();
        Call call = probe.check(ORIGIN, result::complete);

        assertTrue(result.get(5, TimeUnit.SECONDS));
        assertEquals("GET", call.request().method());
        assertEquals("http://192.168.1.10:8080/api/installation/status", call.request().url().toString());
        assertNull(call.request().header("Authorization"));
        assertNull(call.request().header("Cookie"));
        assertTrue(call.request().cacheControl().noCache());
        assertTrue(call.request().cacheControl().noStore());
        assertEquals(TimeUnit.SECONDS.toNanos(5), call.timeout().timeoutNanos());
    }

    private static Interceptor reply(int code, String body) {
        return chain -> new Response.Builder()
                .request(chain.request())
                .protocol(Protocol.HTTP_1_1)
                .code(code)
                .message("Test response")
                .body(ResponseBody.create(body, MediaType.get("application/json")))
                .build();
    }

    @Test
    public void treatsAnUninstalledServerAndHttpErrorsAsReachable() throws Exception {
        assertTrue(check(reply(200, "{\"installed\":false}")));
        assertTrue(check(reply(401, "")));
        assertTrue(check(reply(403, "")));
        assertTrue(check(reply(500, "")));
    }

    private static boolean check(Interceptor interceptor) throws Exception {
        CompletableFuture<Boolean> result = new CompletableFuture<>();
        new PonyServerProbe(new OkHttpClient.Builder().addInterceptor(interceptor).build())
                .check(ORIGIN, result::complete);
        return result.get(5, TimeUnit.SECONDS);
    }

    @Test
    public void rejectsRedirectsAndInvalidInstallationStatus() throws Exception {
        assertFalse(check(reply(302, "")));
        assertFalse(check(reply(200, "<html>Sign in</html>")));
        assertFalse(check(reply(200, "{}")));
        assertFalse(check(reply(200, "{\"installed\":\"true\"}")));
    }

    @Test
    public void treatsTransportFailuresAsOffline() throws Exception {
        assertFalse(check(chain -> {
            throw new ConnectException();
        }));
        assertFalse(check(chain -> {
            throw new SocketTimeoutException();
        }));
    }
}
