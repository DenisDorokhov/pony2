package net.dorokhov.pony2;

import okhttp3.CacheControl;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.CookieJar;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

/**
 * Checks the selected server directly, even on a LAN without internet access.
 * The public installation status endpoint is available before sign-in.
 */
class PonyServerProbe {

    private static final long MAX_STATUS_BYTES = 4096;
    private final OkHttpClient client;

    PonyServerProbe(OkHttpClient client) {
        this.client = client.newBuilder()
                .callTimeout(5, TimeUnit.SECONDS)
                .cookieJar(CookieJar.NO_COOKIES)
                .followRedirects(false)
                .build();
    }

    /**
     * Delivers the result on OkHttp's dispatcher. The caller can cancel the returned call
     * and must ignore any late result after changing servers.
     */
    Call check(HttpUrl origin, Consumer<Boolean> result) {
        Call call = client.newCall(new Request.Builder()
                .url(origin.newBuilder().encodedPath("/api/installation/status").build())
                .cacheControl(new CacheControl.Builder().noCache().noStore().build())
                .build());
        call.enqueue(new Callback() {
            @Override
            public void onFailure(Call call, IOException exception) {
                result.accept(false);
            }

            @Override
            public void onResponse(Call call, Response response) {
                boolean online;
                try (response) {
                    online = isReachable(response);
                } catch (IOException | JSONException exception) {
                    online = false;
                }
                result.accept(online);
            }
        });
        return call;
    }

    private static boolean isReachable(Response response) throws IOException, JSONException {
        // HTTP errors must reach the app instead of being hidden by an offline fallback.
        if (response.code() >= 400) {
            return true;
        }
        // Reject redirects and captive portal pages, including oversized HTML responses.
        ResponseBody body = response.body();
        return response.code() == 200 && body != null && !body.source().request(MAX_STATUS_BYTES + 1) &&
                new JSONObject(body.string()).opt("installed") instanceof Boolean;
    }
}
