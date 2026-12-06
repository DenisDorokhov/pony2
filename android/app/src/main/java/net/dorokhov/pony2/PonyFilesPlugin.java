package net.dorokhov.pony2;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.URLUtil;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.activity.result.ActivityResult;
import androidx.annotation.Nullable;
import com.getcapacitor.BridgeWebViewClient;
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

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Serves Pony audio and images at their app-local paths and writes exports to a document
 * chosen by the user. Credentials and remote file URLs stay inside the app.
 */
@CapacitorPlugin(name = "PonyFiles")
public class PonyFilesPlugin extends Plugin {

    private static final Pattern MEDIA = Pattern.compile("/api/file/(?:audio|externalImage|artwork/(?:small|large))/[a-zA-Z0-9_-]+");
    private static final Pattern EXPORT = Pattern.compile("/api/file/export/(?:song|album)/[a-zA-Z0-9_-]+");
    private final OkHttpClient client = new OkHttpClient.Builder().cookieJar(CookieJar.NO_COOKIES)
            .followRedirects(false).build();
    private volatile @Nullable PonyFileSession session;
    private @Nullable PluginCall pendingSave;
    private @Nullable PonyFileSession pendingOwner;

    @Override
    public void load() {
        getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String path = url.getEncodedPath();
                if (getBridge().getScheme().equals(url.getScheme()) && getBridge().getHost().equals(url.getEncodedAuthority()) &&
                        path != null && MEDIA.matcher(path).matches()) {
                    String query = url.getEncodedQuery();
                    if (request.isForMainFrame() || !"GET".equals(request.getMethod()) ||
                            (query != null && !("apiKey=".equals(query) && path.startsWith("/api/file/artwork/")))) {
                        return error(403);
                    }
                    String range = null;
                    for (Map.Entry<String, String> header : request.getRequestHeaders().entrySet()) {
                        if ("Range".equalsIgnoreCase(header.getKey())) {
                            range = header.getValue();
                            break;
                        }
                    }
                    return media(path, range);
                }
                return super.shouldInterceptRequest(view, request);
            }
        });
    }

    private WebResourceResponse media(String path, @Nullable String range) {
        PonyFileSession owner = session;
        if (owner == null) {
            return error(401);
        }
        try {
            Response response = owner.request("GET", path, range);
            ResponseBody body = response.body();
            MediaType type = body == null ? null : body.contentType();
            if (!response.isSuccessful() || session != owner || type == null ||
                    !("audio".equals(type.type()) || "image".equals(type.type()) || "application/octet-stream".equals(type.toString()))) {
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

    private static WebResourceResponse error(int status) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse("text/plain", "utf-8", status, "Unavailable", headers, null);
    }

    @PluginMethod
    public void configureSession(PluginCall call) {
        HttpUrl origin = HttpUrl.parse(call.getString("origin", ""));
        String userId = call.getString("userId", "");
        String token = call.getString("accessToken", "");
        if (origin == null || !origin.encodedPath().equals("/") || origin.query() != null ||
                origin.fragment() != null || !origin.username().isEmpty() || !origin.password().isEmpty() ||
                userId.trim().isEmpty() || token.trim().isEmpty()) {
            call.reject("Invalid file session credentials.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            if (session == null || !session.matches(origin, userId, token)) {
                clearSession();
                session = new PonyFileSession(client, origin, userId, token);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void clearSession(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            clearSession();
            call.resolve();
        });
    }

    private void clearSession() {
        PonyFileSession old = session;
        session = null;
        if (old != null) {
            old.close();
        }
    }

    @PluginMethod
    public void save(PluginCall call) {
        PonyFileSession owner = session;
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

    private static Response exportHeaders(PonyFileSession owner, String path) throws IOException {
        Response response = owner.request("HEAD", path, null);
        if (response.code() == 405 || response.code() == 501) {
            response.close();
            return owner.request("GET", path, null);
        }
        return response;
    }

    private void chooseDocument(PluginCall call, PonyFileSession owner, String name, String type) {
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
        PonyFileSession owner = pendingOwner;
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

    private static void saveExport(PonyFileSession owner, String path, ContentResolver resolver, Uri uri) throws IOException {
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
        // The pending export belongs to the current file session.
        return null;
    }

    @Override
    protected void handleOnDestroy() {
        clearSession();
    }
}
