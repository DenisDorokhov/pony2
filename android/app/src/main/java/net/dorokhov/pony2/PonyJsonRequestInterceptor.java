package net.dorokhov.pony2;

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

/**
 * Handles cacheable JSON requests from the WebView and keeps the sign-in data
 * under the same cache keys used by subsequent offline requests.
 */
final class PonyJsonRequestInterceptor {

    private static final String INSTALLATION_STATUS = "/api/installation/status";
    private static final String USER = "/api/user";
    private static final Set<String> SHARED_PATHS = Set.of(INSTALLATION_STATUS, "/api/library/artists", "/api/library/genres");
    private static final Set<String> USER_PATHS = Set.of(USER, "/api/playlists", "/api/playlists/like");

    private PonyJsonRequestInterceptor() {
    }

    /**
     * Only handle the WebView's requests to the signed-in server. Preflight has no token
     * and must work even when the network and the browser's preflight cache are unavailable.
     */
    static @Nullable WebResourceResponse intercept(WebResourceRequest request, @Nullable PonyApiSession owner,
                                                   PonyConnectivityPlugin connectivity, String appOrigin) {
        String path = request.getUrl().getEncodedPath();
        if (owner == null || request.isForMainFrame() || path == null ||
                !(SHARED_PATHS.contains(path) || USER_PATHS.contains(path)) ||
                !owner.origin.newBuilder().encodedPath(path).build().equals(HttpUrl.parse(request.getUrl().toString())) ||
                !appOrigin.equals(header(request, "Origin"))) {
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
        try (PonyJsonCache.Request cached = cacheRequest(owner, path)) {
            WebResourceResponse response = requestJson(owner, path, connectivity.beginRequest(owner.origin), cached);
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

    private static PonyJsonCache.Request cacheRequest(PonyApiSession owner, String path) {
        return owner.cache.request(USER_PATHS.contains(path) ? owner.userId : "", path);
    }

    private static WebResourceResponse requestJson(PonyApiSession owner, String path,
                                                   PonyConnectivityPlugin.RequestContext requestContext,
                                                   PonyJsonCache.Request cached) {
        if (requestContext.shouldUseCache()) {
            return serveJson(owner, path, cached, null);
        }
        try (Response response = owner.request("GET", path, null)) {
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
            return serveJson(owner, path, cached, data);
        } catch (IOException exception) {
            if (owner.isClosed()) {
                return error(401);
            }
            requestContext.reportUnreachable();
            return serveJson(owner, path, cached, null);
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
        try (PonyJsonCache.Request profile = cacheRequest(owner, USER);
             PonyJsonCache.Request installation = cacheRequest(owner, INSTALLATION_STATUS)) {
            profile.save(user.toString().getBytes(StandardCharsets.UTF_8));
            installation.save(installationStatus.toString().getBytes(StandardCharsets.UTF_8));
        }
    }
}
