package net.dorokhov.pony2;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebStorage;
import android.webkit.WebView;
import androidx.activity.result.ActivityResult;
import androidx.annotation.Nullable;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import okhttp3.CookieJar;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

import static net.dorokhov.pony2.PonyJsonRequestInterceptor.error;
import static net.dorokhov.pony2.PonyJsonRequestInterceptor.header;

/**
 * Coordinates API and playback sessions, delegates JSON requests from the WebView,
 * serves app-local images and writes exports to user-selected files.
 */
@CapacitorPlugin(name = "PonyApi")
public class PonyApiPlugin extends Plugin {

    private static final int PLAYBACK_TIMEOUT_SECONDS = 5;

    private static final Pattern IMAGE = Pattern.compile("/api/file/(?:externalImage|artwork/(?:small|large))/[a-zA-Z0-9_-]+");
    private static final Pattern EXPORT = Pattern.compile("/api/file/export/(?:song|album)/[a-zA-Z0-9_-]+");
    private final OkHttpClient client = new OkHttpClient.Builder().cookieJar(CookieJar.NO_COOKIES)
            .followRedirects(false).build();
    private PonyConnectivityPlugin connectivity;
    private PonyPlaybackPlugin playback;
    private PonySessionStore sessionStore;
    private volatile @Nullable PonyApiSession session;
    private @Nullable PluginCall pendingSave;
    private @Nullable PonyApiSession pendingOwner;

    @Override
    public void load() {
        sessionStore = new PonySessionStore(getContext());
        connectivity = (PonyConnectivityPlugin) getBridge().getPlugin("PonyConnectivity").getInstance();
        playback = (PonyPlaybackPlugin) getBridge().getPlugin("PonyPlayback").getInstance();
        String appOrigin = getBridge().getScheme() + "://" + getBridge().getHost();
        getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                PonyApiSession owner = session;
                WebResourceResponse response = PonyJsonRequestInterceptor.intercept(request, owner, connectivity, appOrigin);
                if (response != null) {
                    return session == owner ? response : PonyJsonRequestInterceptor.unauthorized(appOrigin);
                }
                Uri url = request.getUrl();
                String path = url.getEncodedPath();
                if (getBridge().getScheme().equals(url.getScheme()) && getBridge().getHost().equals(url.getEncodedAuthority()) &&
                        path != null && IMAGE.matcher(path).matches()) {
                    String query = url.getEncodedQuery();
                    if (request.isForMainFrame() || !"GET".equals(request.getMethod()) ||
                            (query != null && !("apiKey=".equals(query) && path.startsWith("/api/file/artwork/")))) {
                        return error(403);
                    }
                    return image(path, header(request, "Range"));
                }
                return super.shouldInterceptRequest(view, request);
            }
        });
    }

    private WebResourceResponse image(String path, @Nullable String range) {
        PonyApiSession owner = session;
        if (owner == null) {
            return error(401);
        }
        try {
            Response response = owner.request("GET", path, range);
            ResponseBody body = response.body();
            MediaType type = body == null ? null : body.contentType();
            if (!response.isSuccessful() || session != owner || type == null ||
                    !("image".equals(type.type()) || "application/octet-stream".equals(type.toString()))) {
                response.close();
                return error(response.code() >= 400 ? response.code() : 502);
            }
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-store");
            headers.put("Content-Security-Policy", "sandbox; default-src 'none'");
            headers.put("X-Content-Type-Options", "nosniff");
            for (String name : new String[]{"Accept-Ranges", "Content-Length", "Content-Range"}) {
                String value = response.header(name);
                if (value != null) {
                    headers.put(name, value);
                }
            }
            return new WebResourceResponse(type.type() + "/" + type.subtype(), null, response.code(), "OK", headers, body.byteStream());
        } catch (IOException exception) {
            return error(502);
        }
    }

    /**
     * Only a successful network sign-in seeds the cache. A freshly installed server may
     * never receive a separate profile or installation status request before going offline.
     */
    @PluginMethod
    public void configureSession(PluginCall call) {
        HttpUrl origin = PonySessionStore.parseOrigin(call.getString("origin", ""));
        JSObject user = call.getObject("user");
        JSObject status = call.getObject("installationStatus");
        String token = call.getString("accessToken", "");
        if (origin == null || user == null || user.getString("id", "").trim().isEmpty() ||
                status == null || !status.optBoolean("installed") || token.trim().isEmpty()) {
            call.reject("Invalid API session credentials.");
            return;
        }
        PonySessionStore.Credentials credentials = new PonySessionStore.Credentials(origin, user.getString("id"), token);
        if (!sessionStore.save(credentials)) {
            clearSession(call, () -> call.reject("Could not save the API session."));
            return;
        }
        PonyApiSession owner = replaceSession(credentials);
        PonyJsonRequestInterceptor.seedCache(owner, user, status);
        getActivity().runOnUiThread(() -> {
            if (session == owner) {
                connectivity.confirmReachable(origin);
            }
        });
        configurePlayback(call, owner, credentials, new JSObject());
    }

    private PonyApiSession replaceSession(PonySessionStore.Credentials credentials) {
        closeSession();
        PonyApiSession owner = new PonyApiSession(client, credentials.origin(), credentials.userId(),
                credentials.accessToken(), new PonyJsonCache(getContext(), credentials.origin()));
        session = owner;
        return owner;
    }

    /**
     * A playlist edit returns the same data as the detail GET. Update the cached list as well
     * in case the connection drops before the WebView can refresh it.
     */
    @PluginMethod
    public void updatePlaylistCache(PluginCall call) {
        PonyApiSession owner = session;
        JSObject songs = call.getObject("playlistSongs");
        JSONObject playlist = songs == null ? null : songs.optJSONObject("playlist");
        if (owner == null || !owner.origin.equals(PonySessionStore.parseOrigin(call.getString("origin", ""))) ||
                !owner.accepts(call.getString("authorization")) || playlist == null || playlist.optString("id").isEmpty()) {
            call.resolve();
            return;
        }
        boolean deleted = call.getBoolean("deleted", false);
        try (PonyJsonCache.Request details = owner.cache.request(owner.userId, "/api/playlists/" + playlist.optString("id"));
             PonyJsonCache.Request list = owner.cache.request(owner.userId, "/api/playlists")) {
            if (deleted) {
                details.delete();
            } else {
                byte[] data = songs.toString().getBytes(StandardCharsets.UTF_8);
                details.save(data);
                if ("LIKE".equals(playlist.optString("type"))) {
                    try (PonyJsonCache.Request favorites = owner.cache.request(owner.userId, "/api/playlists/like")) {
                        favorites.save(data);
                    }
                }
            }
            list.update(body -> updatePlaylists(body, playlist, deleted));
        }
        call.resolve();
    }

    private static @Nullable byte[] updatePlaylists(byte[] body, JSONObject playlist, boolean deleted) {
        try {
            JSONArray playlists = new JSONArray(new String(body, StandardCharsets.UTF_8));
            int index = 0;
            while (index < playlists.length() &&
                    !playlists.getJSONObject(index).getString("id").equals(playlist.getString("id"))) {
                index++;
            }
            if (deleted) {
                playlists.remove(index);
            } else {
                playlists.put(index, playlist);
            }
            return playlists.toString().getBytes(StandardCharsets.UTF_8);
        } catch (JSONException exception) {
            return null;
        }
    }

    private void closeSession() {
        closeSession(client.dispatcher().executorService());
    }

    private void closeSession(Executor cacheExecutor) {
        PonyApiSession old = session;
        session = null;
        if (old != null) {
            old.close(cacheExecutor);
        }
    }

    private void configurePlayback(PluginCall call, PonyApiSession owner, PonySessionStore.Credentials credentials,
                                   JSObject result) {
        playback.configureSession(credentials).completeOnTimeout(null, PLAYBACK_TIMEOUT_SECONDS, TimeUnit.SECONDS)
                .thenRunAsync(() -> {
                    if (session != owner) {
                        call.reject("The API session has changed.");
                        return;
                    }
                    call.resolve(result);
                }, getActivity()::runOnUiThread);
    }

    /**
     * Reopening the WebView does not prove that the server is reachable. Keep the current
     * connectivity decision and never return credentials for another server.
     */
    @PluginMethod
    public void restoreSession(PluginCall call) {
        HttpUrl origin = PonySessionStore.parseOrigin(call.getString("origin", ""));
        PonySessionStore.Credentials credentials = sessionStore.load();
        if (credentials == null || !credentials.origin().equals(origin)) {
            clearSession(call);
            return;
        }
        PonyApiSession owner = replaceSession(credentials);
        configurePlayback(call, owner, credentials, new JSObject().put("accessToken", credentials.accessToken()));
    }

    @PluginMethod
    public void clearSession(PluginCall call) {
        clearSession(call, () -> call.resolve(new JSObject()));
    }

    private void clearSession(PluginCall call, Runnable cleared) {
        if (!sessionStore.delete()) {
            resetAfterFailedDeletion(call);
            return;
        }
        closeSession();
        playback.clearSession().orTimeout(PLAYBACK_TIMEOUT_SECONDS, TimeUnit.SECONDS).whenComplete((ignored, error) -> {
            if (error != null) {
                call.reject("Could not close the playback session.");
            } else {
                cleared.run();
            }
        });
    }

    /**
     * A failed deletion could restore stale credentials on the next launch. Wait for the
     * database and the player's final queue write before returning to server selection.
     */
    private void resetAfterFailedDeletion(PluginCall call) {
        closeSession(Runnable::run);
        boolean cacheDeleted = PonyJsonCache.deleteAll(getContext());
        // Retry on the plugin thread after freeing disk space, before another sign-in can start.
        boolean credentialsDeleted = sessionStore.delete();
        playback.clearSession().thenRun(() -> PlaybackQueueState.deleteAll(getContext(), queuesDeleted -> {
            if (!credentialsDeleted || !cacheDeleted || !queuesDeleted) {
                // System data removal stops the process. Use it only when file deletion failed.
                getContext().getSystemService(ActivityManager.class).clearApplicationUserData();
            }
            getActivity().runOnUiThread(() -> resetWebView(call));
        }));
    }

    private void resetWebView(PluginCall call) {
        getBridge().getWebView().clearHistory();
        getBridge().getWebView().clearCache(true);
        WebStorage.getInstance().deleteAllData();
        CookieManager.getInstance().removeAllCookies(removed -> call.resolve(new JSObject().put("reset", true)));
    }

    @PluginMethod
    public void exportFile(PluginCall call) {
        PonyApiSession owner = session;
        if (owner == null) {
            call.reject("Sign in to save files.");
            return;
        }
        String path = call.getString("path");
        if (path == null || !EXPORT.matcher(path).matches()) {
            call.reject("Unknown export.");
            return;
        }
        client.dispatcher().executorService().execute(() -> {
            try (Response response = exportHeaders(owner, path)) {
                if (!response.isSuccessful()) {
                    call.reject("Could not download the file.");
                    return;
                }
                String type = response.header("Content-Type", "application/octet-stream").split(";")[0];
                String name = URLUtil.guessFileName(path, response.header("Content-Disposition"), type);
                chooseDocument(call, owner, Uri.decode(name), type);
            } catch (IOException exception) {
                call.reject("Could not download the file.");
            }
        });
    }

    private static Response exportHeaders(PonyApiSession owner, String path) throws IOException {
        Response response = owner.request("HEAD", path, null);
        if (response.code() == 405 || response.code() == 501) {
            response.close();
            return owner.request("GET", path, null);
        }
        return response;
    }

    private void chooseDocument(PluginCall call, PonyApiSession owner, String name, String type) {
        getActivity().runOnUiThread(() -> {
            if (owner != session || pendingSave != null) {
                call.reject("The file can no longer be saved.");
                return;
            }
            pendingSave = call;
            pendingOwner = owner;
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(type).putExtra(Intent.EXTRA_TITLE, name.replace('/', '_').replace('\\', '_'));
            try {
                startActivityForResult(call, intent, "documentChosen");
            } catch (RuntimeException exception) {
                pendingSave = null;
                pendingOwner = null;
                call.reject("Could not open the document picker.");
            }
        });
    }

    @ActivityCallback
    private void documentChosen(@Nullable PluginCall call, ActivityResult result) {
        if (call == null || call != pendingSave) {
            return;
        }
        PonyApiSession owner = pendingOwner;
        pendingSave = null;
        pendingOwner = null;
        Intent data = result.getData();
        Uri uri = data == null ? null : data.getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null || owner == null || owner != session) {
            call.resolve();
            return;
        }
        client.dispatcher().executorService().execute(() -> {
            ContentResolver resolver = getContext().getContentResolver();
            try {
                if (owner != session) {
                    call.resolve();
                    return;
                }
                saveExport(owner, call.getString("path", ""), resolver, uri);
            } catch (IOException | RuntimeException exception) {
                call.reject("Could not save the file.");
                return;
            }
            call.resolve();
        });
    }

    private static OutputStream openDocument(ContentResolver resolver, Uri uri) throws IOException {
        OutputStream output = resolver.openOutputStream(uri, "wt");
        if (output == null) {
            throw new IOException("Missing output stream");
        }
        return output;
    }

    private static void saveExport(PonyApiSession owner, String path, ContentResolver resolver, Uri uri) throws IOException {
        try (Response response = owner.request("GET", path, null)) {
            if (!response.isSuccessful() || response.body() == null) {
                throw new IOException("Missing export");
            }
            try (OutputStream output = openDocument(resolver, uri)) {
                InputStream input = response.body().byteStream();
                byte[] buffer = new byte[32768];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    output.write(buffer, 0, count);
                }
            }
        }
    }

    @Override
    protected @Nullable Bundle saveInstanceState() {
        // The pending export belongs to the current API session.
        return null;
    }

    @Override
    protected void handleOnDestroy() {
        closeSession();
    }
}
