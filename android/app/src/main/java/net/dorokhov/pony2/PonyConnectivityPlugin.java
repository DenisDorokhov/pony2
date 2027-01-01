package net.dorokhov.pony2;

import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Handler;
import android.os.Looper;
import androidx.annotation.MainThread;
import androidx.annotation.Nullable;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import okhttp3.Call;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;

import java.util.Objects;

/**
 * Tracks reachability of the selected Pony server while the activity is in the foreground.
 * Network changes trigger a probe because a LAN server can work without internet access.
 * WebView sees request results immediately. The main looper publishes status changes
 * and schedules retries.
 */
@CapacitorPlugin(name = "PonyConnectivity")
public class PonyConnectivityPlugin extends Plugin {

    private static final long INITIAL_RETRY_MS = 1000;
    private static final long MAX_RETRY_MS = 60000;

    private enum ConnectivityStatus { UNKNOWN, ONLINE, OFFLINE }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final PonyServerProbe probe;
    private final Runnable retry = this::check;
    private final ConnectivityManager.NetworkCallback networkCallback = new ConnectivityManager.NetworkCallback() {
        @Override
        public void onAvailable(Network network) {
            refresh();
        }

        @Override
        public void onLost(Network network) {
            refresh();
        }
    };

    private @Nullable HttpUrl origin;
    private boolean useCache;
    private @Nullable Call pending;
    private boolean resumed;
    private boolean destroyed;
    private long requests;
    private long generation;
    private long retryMs = INITIAL_RETRY_MS;
    private ConnectivityStatus publishedStatus = ConnectivityStatus.UNKNOWN;
    private long revision;

    public PonyConnectivityPlugin() {
        this(new PonyServerProbe(new OkHttpClient()));
    }

    PonyConnectivityPlugin(PonyServerProbe probe) {
        this.probe = probe;
    }

    @Override
    public void load() {
        getContext().getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(networkCallback, handler);
    }

    @PluginMethod
    public void configure(PluginCall call) {
        String value = call.getString("origin");
        HttpUrl server = value == null ? null : HttpUrl.parse(value);
        if (value != null && (server == null || !server.encodedPath().equals("/") || server.query() != null ||
                server.fragment() != null || !server.username().isEmpty() || !server.password().isEmpty())) {
            call.reject("Invalid Pony server origin.");
            return;
        }
        handler.post(() -> configureServer(server, call));
    }

    private synchronized void configureServer(@Nullable HttpUrl server, PluginCall call) {
        if (destroyed) {
            call.reject("The connectivity monitor has stopped.");
            return;
        }
        if (!Objects.equals(origin, server)) {
            origin = server;
            updateStatus(ConnectivityStatus.UNKNOWN);
        }
        if (server != null && call.getBoolean("verified", false)) {
            confirmReachable(server);
        } else {
            refresh();
        }
        call.resolve(snapshot());
    }

    private void updateStatus(ConnectivityStatus next) {
        useCache = next == ConnectivityStatus.OFFLINE;
        if (publishedStatus != next) {
            publishedStatus = next;
            revision++;
            notifyListeners("statusChanged", snapshot());
        }
    }

    private JSObject snapshot() {
        return new JSObject().put("status", publishedStatus.name()).put("revision", revision);
    }

    /**
     * A successful network sign-in or explicit server check supersedes an offline probe.
     * Apply it before the WebView starts loading the session or library.
     */
    @MainThread
    synchronized void confirmReachable(HttpUrl server) {
        if (destroyed || !server.equals(origin)) {
            return;
        }
        resetRequests();
        applyResult(true);
    }

    synchronized boolean isOffline(HttpUrl server) {
        return useCache && server.equals(origin);
    }

    /**
     * Background playback can outlive the activity's network probes. The last offline
     * status should only suppress artwork requests while those probes are active.
     */
    synchronized boolean isOfflineInForeground(HttpUrl server) {
        return resumed && isOffline(server);
    }

    /**
     * Captures a WebView request's cache decision without waiting for the main thread.
     * Only the selected server can supply an offline response.
     */
    synchronized RequestContext beginRequest(HttpUrl server) {
        return new RequestContext(server, ++requests, isOffline(server));
    }

    /**
     * Orders API results with probes, network changes and server switches. A slow request
     * cannot undo a later request's result, even if both used the same server.
     */
    final class RequestContext {
        private final HttpUrl server;
        private final long request;
        private final boolean useCache;

        private RequestContext(HttpUrl server, long request, boolean useCache) {
            this.server = server;
            this.request = request;
            this.useCache = useCache;
        }

        boolean shouldUseCache() {
            return useCache;
        }

        void reportReachable() {
            report(server, request, true);
        }

        void reportUnreachable() {
            report(server, request, false);
        }
    }

    private synchronized void report(HttpUrl server, long request, boolean online) {
        if (!resumed || !server.equals(origin) || request <= generation) {
            return;
        }
        generation = request;
        useCache = !online;
        handler.post(() -> applyRequestResult(request, online));
    }

    private synchronized void applyRequestResult(long request, boolean online) {
        // A burst of failing GETs should keep the first retry deadline.
        if (request != generation || (!online && publishedStatus == ConnectivityStatus.OFFLINE && pending == null)) {
            return;
        }
        cancelProbe();
        applyResult(online);
    }

    private void cancelProbe() {
        handler.removeCallbacks(retry);
        if (pending != null) {
            pending.cancel();
            pending = null;
        }
    }

    private synchronized void refresh() {
        retryMs = INITIAL_RETRY_MS;
        check();
    }

    private synchronized void check() {
        long requestGeneration = resetRequests();
        if (resumed && origin != null) {
            pending = probe.check(origin, online -> handler.post(() -> applyProbeResult(requestGeneration, online)));
        }
    }

    private long resetRequests() {
        cancelProbe();
        // Discard any WebView decision that has not yet reached the main looper.
        useCache = publishedStatus == ConnectivityStatus.OFFLINE;
        generation = ++requests;
        return generation;
    }

    private synchronized void applyProbeResult(long requestGeneration, boolean online) {
        // OkHttp can deliver a result even after cancellation or a server switch.
        if (requestGeneration != generation) {
            return;
        }
        pending = null;
        applyResult(online);
    }

    private void applyResult(boolean online) {
        updateStatus(online ? ConnectivityStatus.ONLINE : ConnectivityStatus.OFFLINE);
        if (online) {
            retryMs = INITIAL_RETRY_MS;
        } else {
            handler.postDelayed(retry, retryMs);
            retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
        }
    }

    @Override
    protected synchronized void handleOnResume() {
        resumed = true;
        refresh();
    }

    @Override
    protected synchronized void handleOnPause() {
        resumed = false;
        resetRequests();
    }

    @Override
    protected synchronized void handleOnDestroy() {
        destroyed = true;
        resumed = false;
        resetRequests();
        origin = null;
        getContext().getSystemService(ConnectivityManager.class).unregisterNetworkCallback(networkCallback);
    }
}
