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
import java.util.concurrent.CompletableFuture;
import java.util.function.Consumer;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 36)
public class PonyConnectivityPluginTest {

    private static final String SERVER = "http://192.168.1.10:8080";
    private static final HttpUrl ORIGIN = HttpUrl.get(SERVER);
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
        assertEquals("UNKNOWN", configure(null).getString("status"));
        assertTrue(calls.isEmpty());
        assertEquals("UNKNOWN", configure(SERVER).getString("status"));
        complete(0, true);
        assertEquals("ONLINE", events.get(0).getString("status"));
        JSObject snapshot = configure(SERVER);
        assertEquals("ONLINE", snapshot.getString("status"));
        assertEquals(events.get(0).optLong("revision"), snapshot.optLong("revision"));
        complete(1, true);
        assertEquals(1, events.size());
    }

    private JSObject configure(@Nullable String origin) {
        return configure(origin, false);
    }

    private JSObject configure(@Nullable String origin, boolean verified) {
        List<JSObject> snapshots = new ArrayList<>();
        plugin.configure(new PluginCall(null, "PonyConnectivity", "1", "configure",
                new JSObject().put("origin", origin).put("verified", verified)) {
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
    public void verifiedServerRetryCanFetchAMissingProfileImmediately() {
        configure(SERVER);
        complete(0, false);
        assertTrue(plugin.beginRequest(ORIGIN).shouldUseCache());
        assertEquals("ONLINE", configure(SERVER, true).getString("status"));
        assertFalse(plugin.beginRequest(ORIGIN).shouldUseCache());
        main.idleFor(Duration.ofMinutes(1));
        assertEquals(1, calls.size());
    }

    @Test
    public void discardsLateResultsWhenTheServerChangesOrIsCleared() {
        configure(SERVER);
        complete(0, true);
        configure(SERVER);
        JSObject changed = configure("https://other.example.org");
        assertEquals("UNKNOWN", changed.getString("status"));
        assertTrue(calls.get(1).isCanceled());
        assertEquals("other.example.org", calls.get(2).request().url().host());
        complete(2, false);
        complete(1, true);
        assertEquals(List.of("ONLINE", "UNKNOWN", "OFFLINE"), statuses());
        assertTrue(events.get(2).optLong("revision") > changed.optLong("revision"));
        assertEquals("UNKNOWN", configure(null).getString("status"));
        main.idleFor(Duration.ofMinutes(2));
        assertEquals(3, calls.size());
    }

    private List<String> statuses() {
        return events.stream().map(event -> event.getString("status")).toList();
    }

    @Test
    public void authenticationClearsOfflineBeforeTheFirstLibraryRequestAndCancelsRetries() {
        configure(SERVER);
        PonyConnectivityPlugin.RequestContext earlier = plugin.beginRequest(ORIGIN);
        complete(0, false);
        assertTrue(plugin.beginRequest(ORIGIN).shouldUseCache());

        earlier.reportUnreachable();
        plugin.confirmReachable(ORIGIN);
        assertFalse(plugin.beginRequest(ORIGIN).shouldUseCache());
        main.idleFor(Duration.ofMinutes(1));
        assertEquals(List.of("OFFLINE", "ONLINE"), statuses());
        assertEquals(1, calls.size());
    }

    @Test
    public void signInSupersedesATimeoutBeforeItsOfflineEventIsPublished() {
        configure(SERVER);
        complete(0, true);
        plugin.beginRequest(ORIGIN).reportUnreachable();
        assertTrue(plugin.beginRequest(ORIGIN).shouldUseCache());
        plugin.confirmReachable(ORIGIN);
        assertFalse(plugin.beginRequest(ORIGIN).shouldUseCache());
        main.idleFor(Duration.ofMinutes(1));
        assertEquals(List.of("ONLINE"), statuses());
        assertEquals(1, calls.size());
    }

    @Test
    public void authenticationSupersedesPendingProbesOnlyForTheCurrentServer() {
        configure(SERVER);
        complete(0, false);
        main.idleFor(Duration.ofSeconds(1));
        plugin.confirmReachable(HttpUrl.get("https://other.example.org"));
        assertTrue(plugin.beginRequest(ORIGIN).shouldUseCache());
        assertFalse(calls.get(1).isCanceled());

        plugin.confirmReachable(ORIGIN);
        assertTrue(calls.get(1).isCanceled());
        complete(1, false);
        assertFalse(plugin.beginRequest(ORIGIN).shouldUseCache());
        assertEquals(List.of("OFFLINE", "ONLINE"), statuses());
    }

    @Test
    public void authenticationDuringPauseClearsOfflineWithoutStartingBackgroundChecks() {
        configure(SERVER);
        complete(0, false);
        plugin.handleOnPause();
        plugin.confirmReachable(ORIGIN);
        assertFalse(plugin.beginRequest(ORIGIN).shouldUseCache());
        main.idleFor(Duration.ofMinutes(1));
        assertEquals(1, calls.size());
        plugin.handleOnResume();
        assertEquals(2, calls.size());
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
        assertEquals(List.of("OFFLINE", "ONLINE"), statuses());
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
        assertEquals(List.of("ONLINE", "OFFLINE", "ONLINE"), statuses());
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
        assertEquals(List.of("OFFLINE", "ONLINE"), statuses());
    }

    @Test
    public void backgroundPlaybackIgnoresTheLastOfflineStatusWhileProbesArePaused() {
        configure(SERVER);
        complete(0, false);
        assertTrue(plugin.isOfflineInForeground(ORIGIN));

        plugin.handleOnPause();
        connectivity.getNetworkCallbacks().iterator().next().onAvailable(ShadowNetwork.newInstance(1));
        assertFalse(plugin.isOfflineInForeground(ORIGIN));
        assertTrue(plugin.isOffline(ORIGIN));
        assertTrue(plugin.beginRequest(ORIGIN).shouldUseCache());
        assertEquals(1, calls.size());

        plugin.handleOnResume();
        complete(1, true);
        assertFalse(plugin.isOfflineInForeground(ORIGIN));
        assertEquals(List.of("OFFLINE", "ONLINE"), statuses());
    }

    @Test
    public void dropsCallbacksAfterActivityRecreation() {
        configure(SERVER);
        plugin.handleOnDestroy();
        plugin.confirmReachable(ORIGIN);
        assertTrue(events.isEmpty());
        assertTrue(connectivity.getNetworkCallbacks().isEmpty());
        assertTrue(calls.get(0).isCanceled());
        start();
        configure(SERVER);
        complete(1, true);
        complete(0, false);
        main.idleFor(Duration.ofMinutes(1));
        assertEquals(1, connectivity.getNetworkCallbacks().size());
        assertEquals(2, calls.size());
        assertEquals(List.of("ONLINE"), statuses());
    }

    @Test
    public void reportsWebViewFailuresOnTheMainThreadAndRetriesWithoutANetworkChange() {
        configure(SERVER);
        complete(0, true);
        PonyConnectivityPlugin.RequestContext first = plugin.beginRequest(ORIGIN);
        PonyConnectivityPlugin.RequestContext second = plugin.beginRequest(ORIGIN);
        CompletableFuture.runAsync(first::reportUnreachable).join();
        assertEquals(List.of("ONLINE"), statuses());
        assertTrue(plugin.beginRequest(ORIGIN).shouldUseCache());
        assertFalse(plugin.beginRequest(HttpUrl.get("https://other.example.org")).shouldUseCache());
        main.idle();
        assertFalse(first.shouldUseCache());
        assertTrue(plugin.beginRequest(ORIGIN).shouldUseCache());
        assertFalse(plugin.beginRequest(HttpUrl.get("https://other.example.org")).shouldUseCache());

        main.idleFor(Duration.ofMillis(500));
        second.reportUnreachable();
        main.idleFor(Duration.ofMillis(500));
        assertEquals(2, calls.size());
        complete(1, true);
        assertFalse(plugin.beginRequest(ORIGIN).shouldUseCache());
        assertEquals(List.of("ONLINE", "OFFLINE", "ONLINE"), statuses());
    }

    @Test
    public void ignoresStaleFailuresAfterANewerHttpResponse() {
        configure(SERVER);
        PonyConnectivityPlugin.RequestContext first = plugin.beginRequest(ORIGIN);
        assertFalse(first.shouldUseCache());
        plugin.beginRequest(ORIGIN).reportReachable();
        main.idle();
        assertTrue(calls.get(0).isCanceled());
        complete(0, false);
        first.reportUnreachable();
        assertFalse(plugin.beginRequest(ORIGIN).shouldUseCache());
        main.idleFor(Duration.ofMinutes(1));
        assertEquals(List.of("ONLINE"), statuses());
        assertEquals(1, calls.size());
    }

    @Test
    public void aNewerHttpResponseStopsRetriesAndAnOlderResponseCannotOverrideIt() {
        configure(SERVER);
        complete(0, true);
        PonyConnectivityPlugin.RequestContext first = plugin.beginRequest(ORIGIN);
        PonyConnectivityPlugin.RequestContext second = plugin.beginRequest(ORIGIN);
        PonyConnectivityPlugin.RequestContext third = plugin.beginRequest(ORIGIN);
        second.reportUnreachable();
        first.reportReachable();
        main.idle();
        assertTrue(plugin.beginRequest(ORIGIN).shouldUseCache());
        third.reportReachable();
        assertFalse(plugin.beginRequest(ORIGIN).shouldUseCache());
        main.idleFor(Duration.ofMinutes(1));
        assertEquals(List.of("ONLINE", "OFFLINE", "ONLINE"), statuses());
        assertEquals(1, calls.size());
    }

    @Test
    public void discardsWebViewResultsAfterSwitchingServersAndAfterDestruction() {
        configure(SERVER);
        complete(0, true);
        PonyConnectivityPlugin.RequestContext previous = plugin.beginRequest(ORIGIN);
        configure("https://other.example.org");
        configure(SERVER);
        previous.reportUnreachable();
        main.idle();
        assertFalse(calls.get(2).isCanceled());
        complete(2, true);

        plugin.beginRequest(HttpUrl.get("https://other.example.org")).reportUnreachable();
        main.idle();
        plugin.beginRequest(ORIGIN).reportUnreachable();
        plugin.handleOnDestroy();
        main.idleFor(Duration.ofMinutes(1));
        assertEquals(List.of("ONLINE", "UNKNOWN", "ONLINE"), statuses());
        assertEquals(3, calls.size());
        start();
    }
}
