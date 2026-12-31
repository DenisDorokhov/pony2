package net.dorokhov.pony2;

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

/**
 * Binds WebView API requests and exports to one signed-in Pony server. Closing the session also
 * cancels calls whose response bodies are still being consumed by WebView or an export.
 */
final class PonyApiSession extends EventListener {

    final HttpUrl origin;
    final PonyJsonCache cache;
    private final String userId;
    private final String token;
    private final OkHttpClient client;
    private final Set<Call> calls = new HashSet<>();
    private volatile boolean closed;

    PonyApiSession(OkHttpClient client, HttpUrl origin, String userId, String token, PonyJsonCache cache) {
        this.origin = origin;
        this.userId = userId;
        this.token = token;
        this.cache = cache;
        this.client = client.newBuilder().eventListener(this).build();
    }

    boolean matches(HttpUrl origin, String userId, String token) {
        return this.origin.equals(origin) && this.userId.equals(userId) && this.token.equals(token);
    }

    boolean accepts(@Nullable String authorization) {
        return !closed && ("Bearer " + token).equals(authorization);
    }

    boolean isClosed() {
        return closed;
    }

    Response request(String method, String path, @Nullable String range) throws IOException {
        Request.Builder request = new Request.Builder()
                .method(method, null)
                .url(origin.newBuilder().encodedPath(path).build())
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

    synchronized void close() {
        closed = true;
        for (Call call : calls) {
            call.cancel();
        }
        client.dispatcher().executorService().execute(cache::close);
    }
}
