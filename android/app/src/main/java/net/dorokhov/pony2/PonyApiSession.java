package net.dorokhov.pony2;

import android.content.Context;
import androidx.annotation.Nullable;
import okhttp3.Call;
import okhttp3.EventListener;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

import java.io.IOException;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.Executor;

/**
 * Binds WebView API requests and exports to one signed-in Pony server. Closing the session also
 * cancels calls whose response bodies are still being consumed by WebView or an export.
 */
final class PonyApiSession extends EventListener {

    final HttpUrl origin;
    final PonyJsonCache cache;
    final String userId;
    private final PonyImageCache images;
    private final String token;
    private final OkHttpClient client;
    private final Set<Call> calls = new HashSet<>();
    private volatile boolean closed;

    PonyApiSession(Context context, OkHttpClient client, PonySessionStore.Credentials credentials, PonyConnectivityPlugin connectivity) {
        origin = credentials.origin();
        userId = credentials.userId();
        token = credentials.accessToken();
        cache = new PonyJsonCache(context, origin);
        images = new PonyImageCache(context, origin);
        this.client = client.newBuilder().eventListener(this).addInterceptor(new PonyImageInterceptor(images, connectivity)).build();
    }

    boolean accepts(@Nullable String authorization) {
        return !closed && ("Bearer " + token).equals(authorization);
    }

    boolean isClosed() {
        return closed;
    }

    Response request(String method, String path, @Nullable String range) throws IOException {
        return request(method, path, range, null);
    }

    Response request(String method, String path, @Nullable String range, @Nullable String encodedQuery) throws IOException {
        Request.Builder request = new Request.Builder()
                .method(method, null)
                .url(origin.newBuilder().encodedPath(path).encodedQuery(encodedQuery).build())
                .header("Authorization", "Bearer " + token);
        if (range != null) {
            request.header("Range", range);
        }
        return client.newCall(request.build()).execute();
    }

    @Override
    public synchronized void callStart(Call call) {
        if (closed) {
            call.cancel();
        } else {
            calls.add(call);
        }
    }

    @Override
    public synchronized void callEnd(Call call) {
        calls.remove(call);
    }

    @Override
    public synchronized void callFailed(Call call, IOException exception) {
        calls.remove(call);
    }

    synchronized void close(Executor cacheExecutor) {
        closed = true;
        for (Call call : calls) {
            call.cancel();
        }
        cacheExecutor.execute(() -> {
            cache.close();
            images.close();
        });
    }
}
