package net.dorokhov.pony2;

import android.app.ActivityManager;
import android.content.Context;
import android.content.ContextWrapper;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Looper;
import android.webkit.CookieManager;
import com.getcapacitor.CapConfig;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowWebView;
import org.robolectric.util.ReflectionHelpers;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.function.BiConsumer;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 36)
public class PonyApiPluginTest {

    private static final HttpUrl ORIGIN = HttpUrl.get("https://pony.example.org/");
    private static final String APP_ORIGIN = "https://localhost";

    @Test
    public void opensAndRestoresPlaybackWithoutPassingTheUserIdBackToWebView() {
        try (ActivityController<MainActivity> controller = Robolectric.buildActivity(MainActivity.class)) {
            MainActivity activity = startActivity(controller);
            PonyApiPlugin plugin = (PonyApiPlugin) activity.getBridge().getPlugin("PonyApi").getInstance();
            List<PonySessionStore.Credentials> configured = new ArrayList<>();
            ReflectionHelpers.setField(plugin, "playback", new PonyPlaybackPlugin() {
                @Override
                CompletableFuture<Void> configureSession(PonySessionStore.Credentials credentials) {
                    configured.add(credentials);
                    return CompletableFuture.completedFuture(null);
                }

                @Override
                CompletableFuture<Void> clearSession() {
                    configured.clear();
                    return CompletableFuture.completedFuture(null);
                }
            });
            PonySessionStore.Credentials credentials = new PonySessionStore.Credentials(ORIGIN, "user", "test-token");
            SessionCall login = new SessionCall("configureSession", new JSObject()
                    .put("origin", ORIGIN.toString()).put("accessToken", credentials.accessToken())
                    .put("user", new JSObject().put("id", credentials.userId()))
                    .put("installationStatus", new JSObject().put("installed", true)));
            plugin.configureSession(login);
            assertEquals(0, login.resolved().length());
            assertEquals(List.of(credentials), configured);

            SessionCall restore = new SessionCall("restoreSession", new JSObject().put("origin", ORIGIN.toString()));
            plugin.restoreSession(restore);
            assertEquals(List.of(credentials, credentials), configured);
            assertEquals(1, restore.resolved().length());
            assertEquals(credentials.accessToken(), restore.resolved().getString("accessToken"));

            SessionCall logout = new SessionCall("clearSession", new JSObject());
            plugin.clearSession(logout);
            assertEquals(0, logout.resolved().length());
            assertTrue(configured.isEmpty());
            assertNull(new PonySessionStore(activity).load());
        }
    }

    private MainActivity startActivity(ActivityController<MainActivity> controller) {
        // Robolectric has no WebView provider for Capacitor's service worker controller.
        PackageInfo webView = new PackageInfo();
        webView.packageName = "com.android.webview";
        webView.versionName = "140.0.0.0";
        ShadowWebView.setCurrentWebViewPackage(webView);
        ReflectionHelpers.setField(controller.get(), "config", new CapConfig.Builder(controller.get())
                .setResolveServiceWorkerRequests(false).create());
        return controller.setup().get();
    }

    private static final class SessionCall extends PluginCall {
        private final CompletableFuture<JSObject> result = new CompletableFuture<>();

        SessionCall(String method, JSObject data) {
            super(null, "PonyApi", "1", method, data);
        }

        @Override
        public void resolve(JSObject data) {
            result.complete(data);
        }

        @Override
        public void reject(String message) {
            result.completeExceptionally(new AssertionError(message));
        }

        JSObject resolved() {
            assertTrue(result.isDone());
            return result.join();
        }
    }

    @Test
    public void restoringAnotherServerDiscardsCredentialsAndClosesBothSessions() {
        PonySessionStore store = new PonySessionStore(RuntimeEnvironment.getApplication());
        assertTrue(store.save(new PonySessionStore.Credentials(ORIGIN, "user", "test-token")));
        PonyApiPlugin plugin = new PonyApiPlugin();
        PonyApiSession session = attachSession(plugin);
        ReflectionHelpers.setField(plugin, "sessionStore", store);
        CompletableFuture<Void> cleared = new CompletableFuture<>();
        ReflectionHelpers.setField(plugin, "playback", new PonyPlaybackPlugin() {
            @Override
            CompletableFuture<Void> clearSession() {
                return cleared;
            }
        });
        SessionCall restore = new SessionCall("restoreSession", new JSObject().put("origin", "https://other.example.org"));
        plugin.restoreSession(restore);
        assertTrue(session.isClosed());
        assertNull(store.load());
        assertFalse(restore.result.isDone());
        cleared.complete(null);
        assertEquals(0, restore.resolved().length());
    }

    private PonyApiSession attachSession(PonyApiPlugin plugin) {
        PonyApiSession session = new PonyApiSession(new OkHttpClient(), ORIGIN, "user", "test-token",
                new PonyJsonCache(RuntimeEnvironment.getApplication(), ORIGIN));
        ReflectionHelpers.setField(plugin, "session", session);
        return session;
    }

    @Test
    public void failedSessionDeletionResetsLocalDataAfterPendingWrites() throws Exception {
        checkReset(new FailingDeleteContext(), new SessionCall("clearSession", new JSObject()), PonyApiPlugin::clearSession);
    }

    @Test
    public void deletionExceptionDuringRestoreResetsLocalData() throws Exception {
        Context context = new FailingDeleteContext() {
            @Override
            boolean failDeletion() {
                throw new SecurityException("Cannot delete the session file.");
            }
        };
        SessionCall restore = new SessionCall("restoreSession", new JSObject().put("origin", "https://other.example.org"));
        checkReset(context, restore, PonyApiPlugin::restoreSession);
    }

    @Test
    public void failedRollbackOfUnpersistedCredentialsResetsLocalData() throws Exception {
        Context context = new FailingDeleteContext() {
            @Override
            public SharedPreferences getSharedPreferences(String name, int mode) {
                // A deep proxy keeps the editor chain intact and returns false from commit().
                return ReflectionHelpers.createDeepProxy(SharedPreferences.class);
            }
        };
        SessionCall login = new SessionCall("configureSession", new JSObject()
                .put("origin", ORIGIN.toString()).put("accessToken", "new-token")
                .put("user", new JSObject().put("id", "user"))
                .put("installationStatus", new JSObject().put("installed", true)));
        checkReset(context, login, PonyApiPlugin::configureSession);
    }

    @Test
    public void repeatedDeletionFailureRequestsSystemDataRemoval() throws Exception {
        try (ActivityController<MainActivity> controller = Robolectric.buildActivity(MainActivity.class)) {
            MainActivity activity = startActivity(controller);
            PonyApiPlugin plugin = (PonyApiPlugin) activity.getBridge().getPlugin("PonyApi").getInstance();
            Context context = new FailingDeleteContext() {
                @Override
                public boolean deleteSharedPreferences(String name) {
                    return false;
                }
            };
            ReflectionHelpers.setField(plugin, "sessionStore", new PonySessionStore(context));
            SessionCall clear = new SessionCall("clearSession", new JSObject());
            plugin.clearSession(clear);
            awaitReset(clear);
            assertTrue(shadowOf(activity.getSystemService(ActivityManager.class)).isApplicationUserDataCleared());
        }
    }

    private static class FailingDeleteContext extends ContextWrapper {
        private boolean first = true;

        FailingDeleteContext() {
            super(RuntimeEnvironment.getApplication());
        }

        @Override
        public Context getApplicationContext() {
            return this;
        }

        @Override
        public boolean deleteSharedPreferences(String name) {
            if (first) {
                first = false;
                return failDeletion();
            }
            return super.deleteSharedPreferences(name);
        }

        boolean failDeletion() {
            return false;
        }
    }

    private void checkReset(Context context, SessionCall call, BiConsumer<PonyApiPlugin, PluginCall> invoke) throws Exception {
        try (ActivityController<MainActivity> controller = Robolectric.buildActivity(MainActivity.class)) {
            MainActivity activity = startActivity(controller);
            PonyApiPlugin plugin = (PonyApiPlugin) activity.getBridge().getPlugin("PonyApi").getInstance();
            PonyApiSession session = attachSession(plugin);
            PonySessionStore store = new PonySessionStore(activity);
            assertTrue(store.save(new PonySessionStore.Credentials(ORIGIN, "user", "test-token")));
            File credentials = new File(activity.getApplicationInfo().dataDir, "shared_prefs/pony-session.xml");
            assertTrue(credentials.isFile());
            try (PonyJsonCache.Request artists = session.cache.request("", "/api/library/artists")) {
                artists.save("[]".getBytes(StandardCharsets.UTF_8));
            }
            assertTrue(new File(activity.getFilesDir(), "offline").isDirectory());
            CookieManager.getInstance().setCookie(APP_ORIGIN, "test=1");
            String queue = PlaybackQueueState.resolveQueueStateFileName(ORIGIN.toString(), "user");
            new PlaybackQueueState(List.of("song"), null, 0, 0, "NORMAL").storeState(activity, queue);
            ReflectionHelpers.setField(plugin, "sessionStore", new PonySessionStore(context));
            invoke.accept(plugin, call);
            awaitReset(call);
            assertFalse(shadowOf(activity.getSystemService(ActivityManager.class)).isApplicationUserDataCleared());
            assertTrue(shadowOf(activity.getBridge().getWebView()).wasClearHistoryCalled());
            assertTrue(shadowOf(activity.getBridge().getWebView()).didClearCacheIncludeDiskFiles());
            assertFalse(CookieManager.getInstance().hasCookies());
            assertTrue(session.isClosed());
            assertFalse(credentials.exists());
            assertNull(new PonySessionStore(activity).load());
            assertFalse(new File(activity.getFilesDir(), "offline").exists());
            assertFalse(new File(activity.getFilesDir(), queue).exists());
            PonySessionStore.Credentials next = new PonySessionStore.Credentials(ORIGIN, "user", "next-token");
            assertTrue(store.save(next));
            assertEquals(next, new PonySessionStore(activity).load());
        }
    }

    private void awaitReset(SessionCall call) throws Exception {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        while (!call.result.isDone() && System.nanoTime() < deadline) {
            shadowOf(Looper.getMainLooper()).idle();
            Thread.sleep(1);
        }
        assertTrue(call.result.get(1, TimeUnit.SECONDS).getBoolean("reset", false));
    }
}
