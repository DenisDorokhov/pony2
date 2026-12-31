package net.dorokhov.pony2;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Looper;
import androidx.annotation.Nullable;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import okhttp3.Call;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowConnectivityManager;
import org.robolectric.shadows.ShadowLooper;
import org.robolectric.shadows.ShadowNetwork;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 36)
public class PonyConnectivityPluginTest {

    private static final String SERVER = "http://192.168.1.10:8080";
    private final ShadowLooper main = shadowOf(Looper.getMainLooper());
    private final List<JSObject> events = new ArrayList<>();
    private final List<Consumer<Boolean>> results = new ArrayList<>();
    private final OkHttpClient client = new OkHttpClient();
    private final List<Call> calls = new ArrayList<>();
    private final PonyServerProbe probe = new PonyServerProbe(client) {
        @Override
        Call check(HttpUrl origin, Consumer<Boolean> result) {
            Call call = client.newCall(new Request.Builder().url(origin).build());
            calls.add(call);
            results.add(result);
            return call;
        }
    };

    private PonyConnectivityPlugin plugin;
    private ShadowConnectivityManager connectivity;

    @Before
    public void start() {
        plugin = new PonyConnectivityPlugin(probe) {
            @Override
            public Context getContext() {
                return RuntimeEnvironment.getApplication();
            }

            @Override
            protected void notifyListeners(String event, JSObject data) {
                assertEquals("statusChanged", event);
                events.add(data);
            }
        };
        connectivity = shadowOf(plugin.getContext().getSystemService(ConnectivityManager.class));
        plugin.load();
        plugin.handleOnResume();
    }

    @After
    public void stop() {
        plugin.handleOnDestroy();
    }

    @Test
    public void returnsTheCurrentSnapshotWithoutDuplicatingEventsWhenWebViewReloads() {
        assertEquals("unknown", configure(null).getString("status"));
        assertTrue(calls.isEmpty());
        assertEquals("unknown", configure(SERVER).getString("status"));
        complete(0, true);
        assertEquals("online", events.get(0).getString("status"));
        JSObject snapshot = configure(SERVER);
        assertEquals("online", snapshot.getString("status"));
        assertEquals(events.get(0).optLong("revision"), snapshot.optLong("revision"));
        complete(1, true);
        assertEquals(1, events.size());
    }

    private JSObject configure(@Nullable String origin) {
        List<JSObject> snapshots = new ArrayList<>();
        plugin.configure(new PluginCall(null, "PonyConnectivity", "1", "configure", new JSObject().put("origin", origin)) {
            @Override
            public void resolve(JSObject data) {
                snapshots.add(data);
            }
        });
        main.idle();
        return snapshots.get(0);
    }

    private void complete(int index, boolean online) {
        results.get(index).accept(online);
        main.idle();
    }

    @Test
    public void discardsLateResultsWhenTheServerChangesOrIsCleared() {
        configure(SERVER);
        complete(0, true);
        configure(SERVER);
        JSObject changed = configure("https://other.example.org");
        assertEquals("unknown", changed.getString("status"));
        assertTrue(calls.get(1).isCanceled());
        assertEquals("other.example.org", calls.get(2).request().url().host());
        complete(2, false);
        complete(1, true);
        assertEquals(List.of("online", "unknown", "offline"), statuses());
        assertTrue(events.get(2).optLong("revision") > changed.optLong("revision"));
        assertEquals("unknown", configure(null).getString("status"));
        main.idleFor(Duration.ofMinutes(2));
        assertEquals(3, calls.size());
    }

    private List<String> statuses() {
        return events.stream().map(event -> event.getString("status")).toList();
    }

    @Test
    public void retriesWithIncreasingDelaysAndStopsWhenTheServerReturns() {
        configure(SERVER);
        for (int delay : new int[]{1, 2, 4, 8, 16, 32, 60, 60}) {
            int count = calls.size();
            complete(count - 1, false);
            main.idleFor(Duration.ofSeconds(delay).minusMillis(1));
            assertEquals(count, calls.size());
            main.idleFor(Duration.ofMillis(1));
            assertEquals(count + 1, calls.size());
        }
        complete(8, true);
        main.idleFor(Duration.ofMinutes(3));
        assertEquals(9, calls.size());
        assertEquals(List.of("offline", "online"), statuses());
    }

    @Test
    public void rechecksOnNetworkLossAndRecoveryWithoutWaitingForTheRetry() {
        configure(SERVER);
        complete(0, true);
        Network network = ShadowNetwork.newInstance(1);
        ConnectivityManager.NetworkCallback callback = connectivity.getNetworkCallbacks().iterator().next();
        callback.onLost(network);
        complete(1, false);
        callback.onAvailable(network);
        complete(2, true);
        main.idleFor(Duration.ofMinutes(1));
        assertEquals(3, calls.size());
        assertEquals(List.of("online", "offline", "online"), statuses());
    }

    @Test
    public void pausesRetriesAndChecksImmediatelyOnResume() {
        configure(SERVER);
        complete(0, false);
        plugin.handleOnPause();
        main.idleFor(Duration.ofMinutes(2));
        assertEquals(1, calls.size());
        plugin.handleOnResume();
        complete(1, true);
        assertEquals(List.of("offline", "online"), statuses());
    }

    @Test
    public void dropsCallbacksAfterActivityRecreation() {
        configure(SERVER);
        plugin.handleOnDestroy();
        assertTrue(connectivity.getNetworkCallbacks().isEmpty());
        assertTrue(calls.get(0).isCanceled());
        start();
        configure(SERVER);
        complete(1, true);
        complete(0, false);
        main.idleFor(Duration.ofMinutes(1));
        assertEquals(1, connectivity.getNetworkCallbacks().size());
        assertEquals(2, calls.size());
        assertEquals(List.of("online"), statuses());
    }
}
