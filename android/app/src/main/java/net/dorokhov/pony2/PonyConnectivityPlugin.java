package net.dorokhov.pony2;

import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Handler;
import android.os.Looper;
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
 * All state transitions and snapshot revisions are serialized on the main looper.
 */
@CapacitorPlugin(name = "PonyConnectivity")
public class PonyConnectivityPlugin extends Plugin {

    private static final long INITIAL_RETRY_MS = 1000;
    private static final long MAX_RETRY_MS = 60000;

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
    private @Nullable Call pending;
    private boolean resumed;
    private boolean destroyed;
    private long generation;
    private long retryMs = INITIAL_RETRY_MS;
    private String status = "unknown";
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
        handler.post(() -> {
            if (destroyed) {
                call.reject("The connectivity monitor has stopped.");
                return;
            }
            if (!Objects.equals(origin, server)) {
                origin = server;
                updateStatus("unknown");
            }
            refresh();
            call.resolve(snapshot());
        });
    }

    private void updateStatus(String next) {
        if (!status.equals(next)) {
            status = next;
            revision++;
            notifyListeners("statusChanged", snapshot());
        }
    }

    private JSObject snapshot() {
        return new JSObject().put("status", status).put("revision", revision);
    }

    private void refresh() {
        cancelCheck();
        retryMs = INITIAL_RETRY_MS;
        if (resumed && origin != null) {
            check();
        }
    }

    private void cancelCheck() {
        generation++;
        handler.removeCallbacks(retry);
        if (pending != null) {
            pending.cancel();
            pending = null;
        }
    }

    private void check() {
        long requestGeneration = generation;
        pending = probe.check(origin, online -> handler.post(() -> {
            // OkHttp can deliver a result even after cancellation or a server switch.
            if (requestGeneration != generation) {
                return;
            }
            pending = null;
            updateStatus(online ? "online" : "offline");
            if (!online) {
                handler.postDelayed(retry, retryMs);
                retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
            }
        }));
    }

    @Override
    protected void handleOnResume() {
        resumed = true;
        refresh();
    }

    @Override
    protected void handleOnPause() {
        resumed = false;
        cancelCheck();
    }

    @Override
    protected void handleOnDestroy() {
        destroyed = true;
        resumed = false;
        cancelCheck();
        getContext().getSystemService(ConnectivityManager.class).unregisterNetworkCallback(networkCallback);
    }
}
