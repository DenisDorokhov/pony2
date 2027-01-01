package net.dorokhov.pony2;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import androidx.annotation.Nullable;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Handles cacheable JSON requests from the WebView and keeps the sign-in data
 * under the same cache keys used by subsequent offline requests.
 */
final class PonyJsonRequestInterceptor {

    private static final String INSTALLATION_STATUS = "/api/installation/status";
    private static final String USER = "/api/user";
    private static final String SEARCH = "/api/library/search";
    private static final Set<String> SHARED_PATHS = Set.of(INSTALLATION_STATUS, "/api/library/artists",
            "/api/library/genres", "/api/library/scanStatistics", SEARCH);
    private static final Pattern DISCOGRAPHY = Pattern.compile(PonyJsonCache.ARTIST_SONGS + "(?:byAlbum/)?[a-zA-Z0-9_-]+");
    private static final Pattern BIOGRAPHY = Pattern.compile("/api/library/artistBiography/[a-zA-Z0-9_-]+");
    private static final Pattern PLAYLIST = Pattern.compile("/api/playlists(?:/[a-zA-Z0-9_-]+)?");

    private PonyJsonRequestInterceptor() {
    }

    /**
     * Only handle the WebView's requests to the signed-in server. Preflight has no token
     * and must work even when the network and the browser's preflight cache are unavailable.
     */
    static @Nullable WebResourceResponse intercept(WebResourceRequest request, @Nullable PonyApiSession owner,
                                                   PonyConnectivityPlugin connectivity, String appOrigin) {
        String path = request.getUrl().getEncodedPath();
        if (owner == null || request.isForMainFrame() || path == null || !appOrigin.equals(header(request, "Origin"))) {
            return null;
        }
        boolean personal = USER.equals(path) || "/api/history".equals(path) || PLAYLIST.matcher(path).matches();
        if (!personal && !SHARED_PATHS.contains(path) && !DISCOGRAPHY.matcher(path).matches() && !BIOGRAPHY.matcher(path).matches()) {
            return null;
        }
        HttpUrl url = HttpUrl.parse(request.getUrl().toString());
        if (url == null || !owner.origin.newBuilder().encodedPath(path).encodedQuery(url.encodedQuery()).build().equals(url)) {
            return null;
        }
        String key = path;
        if (SEARCH.equals(path)) {
            String query = url.queryParameter("query");
            if (url.querySize() != 1 || query == null) {
                return null;
            }
            // Equivalent encodings share a cache entry. Forward the original encoded query to the server.
            key += "?query=" + Uri.encode(query);
        } else if (url.encodedQuery() != null) {
            return null;
        }
        if ("OPTIONS".equals(request.getMethod()) && "GET".equals(header(request, "Access-Control-Request-Method"))) {
            Map<String, String> headers = new HashMap<>();
            headers.put("Access-Control-Allow-Methods", "GET");
            headers.put("Access-Control-Allow-Headers", "Authorization, Content-Type");
            headers.put("Cache-Control", "no-store");
            return cors(new WebResourceResponse("text/plain", "utf-8", 204, "No Content", headers,
                    new ByteArrayInputStream(new byte[0])), appOrigin);
        }
        if (!"GET".equals(request.getMethod())) {
            return null;
        }
        String authorization = header(request, "Authorization");
        // Server selection checks the address anonymously and must always reach the network.
        if (INSTALLATION_STATUS.equals(path) && authorization == null) {
            return null;
        }
        if (!owner.accepts(authorization)) {
            return unauthorized(appOrigin);
        }
        try (PonyJsonCache.Request cached = owner.cache.request(personal ? owner.userId : "", key)) {
            WebResourceResponse response = requestJson(owner, url, connectivity.beginRequest(owner.origin), cached);
            return cors(owner.isClosed() ? error(401) : response, appOrigin);
        }
    }

    static @Nullable String header(WebResourceRequest request, String name) {
        for (Map.Entry<String, String> header : request.getRequestHeaders().entrySet()) {
            if (name.equalsIgnoreCase(header.getKey())) {
                return header.getValue();
            }
        }
        return null;
    }

    private static WebResourceResponse cors(WebResourceResponse response, String appOrigin) {
        response.getResponseHeaders().put("Access-Control-Allow-Origin", appOrigin);
        return response;
    }

    static WebResourceResponse unauthorized(String appOrigin) {
        return cors(error(401), appOrigin);
    }

    static WebResourceResponse error(int status) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse("text/plain", "utf-8", status, "Unavailable", headers, null);
    }

    private static WebResourceResponse requestJson(PonyApiSession owner, HttpUrl url,
                                                   PonyConnectivityPlugin.RequestContext requestContext,
                                                   PonyJsonCache.Request cached) {
        if (requestContext.shouldUseCache()) {
            return serveJson(owner, url.encodedPath(), cached, null);
        }
        try (Response response = owner.request("GET", url.encodedPath(), null, url.encodedQuery())) {
            if (owner.isClosed()) {
                return error(401);
            }
            ResponseBody body = response.body();
            if (response.code() >= 400) {
                requestContext.reportReachable();
                try {
                    return json(response.code(), body == null ? new byte[0] : body.bytes());
                } catch (IOException exception) {
                    return error(response.code());
                }
            }
            MediaType type = body == null ? null : body.contentType();
            if (response.code() != 200 || type == null || !"application".equals(type.type()) || !"json".equals(type.subtype())) {
                return error(502);
            }
            byte[] data = body.bytes();
            if (owner.isClosed()) {
                return error(401);
            }
            requestContext.reportReachable();
            return serveJson(owner, url.encodedPath(), cached, data);
        } catch (IOException exception) {
            if (owner.isClosed()) {
                return error(401);
            }
            requestContext.reportUnreachable();
            return serveJson(owner, url.encodedPath(), cached, null);
        }
    }

    private static WebResourceResponse serveJson(PonyApiSession owner, String path, PonyJsonCache.Request cached,
                                                 @Nullable byte[] networkBody) {
        byte[] data = networkBody != null ? networkBody : cached.read();
        if (data == null) {
            return json(503, """
                    {"code":"OFFLINE_CACHE_MISS","message":"Data is unavailable offline.","arguments":[],"fieldViolations":[]}
                    """.getBytes(StandardCharsets.UTF_8));
        }
        // The profile establishes the active identity. Never cache or serve another account under this user ID.
        if (USER.equals(path)) {
            try {
                if (!owner.userId.equals(new JSONObject(new String(data, StandardCharsets.UTF_8)).getString("id"))) {
                    return error(401);
                }
            } catch (JSONException exception) {
                return error(502);
            }
        }
        return json(200, networkBody != null ? cached.save(data) : data);
    }

    private static WebResourceResponse json(int status, byte[] data) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        headers.put("X-Content-Type-Options", "nosniff");
        return new WebResourceResponse("application/json", "utf-8", status, status == 200 ? "OK" : "Unavailable",
                headers, new ByteArrayInputStream(data));
    }

    static void seedCache(PonyApiSession owner, JSONObject user, JSONObject installationStatus) {
        try (PonyJsonCache.Request profile = owner.cache.request(owner.userId, USER);
             PonyJsonCache.Request installation = owner.cache.request("", INSTALLATION_STATUS)) {
            profile.save(user.toString().getBytes(StandardCharsets.UTF_8));
            installation.save(installationStatus.toString().getBytes(StandardCharsets.UTF_8));
        }
    }
}
