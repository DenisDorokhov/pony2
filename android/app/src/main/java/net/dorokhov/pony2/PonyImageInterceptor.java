package net.dorokhov.pony2;

import androidx.annotation.Nullable;
import okhttp3.Interceptor;
import okhttp3.MediaType;
import okhttp3.Protocol;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

import java.io.IOException;
import java.util.regex.Pattern;

/**
 * Shares full images between local WebView URLs and Media3. The player runs independently
 * of the activity and supplies its offline decision through the request's cache control.
 */
final class PonyImageInterceptor implements Interceptor {

    static final Pattern IMAGE = Pattern.compile("/api/file/(?:externalImage|artwork/(?:small|large))/[a-zA-Z0-9_-]+");
    static final long MAX_ARTWORK_BYTES = 2L * 1024 * 1024;
    private final PonyImageCache cache;
    private final @Nullable PonyConnectivityPlugin connectivity;

    PonyImageInterceptor(PonyImageCache cache, @Nullable PonyConnectivityPlugin connectivity) {
        this.cache = cache;
        this.connectivity = connectivity;
    }

    @Override
    public Response intercept(Chain chain) throws IOException {
        Request request = chain.request();
        String path = request.url().encodedPath();
        if (!"GET".equals(request.method()) || !IMAGE.matcher(path).matches()) {
            return chain.proceed(request);
        }
        PonyConnectivityPlugin.RequestContext context = connectivity == null ? null : connectivity.beginRequest(cache.origin);
        if (request.cacheControl().onlyIfCached() || context != null && context.shouldUseCache()) {
            return cached(request);
        }
        String lastModified = request.header("Range") == null ? cache.lastModified(path) : null;
        Request network = lastModified == null ? request : request.newBuilder().header("If-Modified-Since", lastModified).build();
        try {
            Response response = chain.proceed(network);
            if (response.code() == 304 && lastModified != null) {
                response.close();
                response = cached(request);
            } else if (response.code() == 200 || response.code() == 206) {
                response = image(request, response);
                if (!response.isSuccessful()) {
                    return response;
                }
            } else if (response.code() < 400) {
                // A redirect to a Wi-Fi login page must not supersede the server probe.
                return response;
            }
            if (context != null) {
                context.reportReachable();
            }
            return response;
        } catch (IOException exception) {
            if (chain.call().isCanceled()) {
                throw exception;
            }
            if (context != null) {
                context.reportUnreachable();
            }
            return cached(request);
        }
    }

    private Response cached(Request request) {
        ResponseBody body = cache.read(request.url().encodedPath());
        if (body == null) {
            return error(request, 503);
        }
        return new Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .header("Content-Type", body.contentType().toString()).header("Content-Length", Long.toString(body.contentLength()))
                .body(body).build();
    }

    private static Response error(Request request, int code) {
        return new Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("Unavailable")
                .body(ResponseBody.create(new byte[0], null)).build();
    }

    private Response image(Request request, Response response) throws IOException {
        ResponseBody body = response.body();
        MediaType type = body == null ? null : body.contentType();
        if (type == null || !("image".equals(type.type()) || "application/octet-stream".equals(type.toString()))) {
            response.close();
            return error(request, 502);
        }
        try {
            if (body.contentLength() <= 0 && body.source().exhausted()) {
                response.close();
                return error(request, 502);
            }
            // FileDistributor includes Content-Range even on a full 200.
            if (response.code() == 206) {
                return response;
            }
            // Only the player limits artwork size. WebView streams external photos of any size.
            if (connectivity == null && body.source().request(MAX_ARTWORK_BYTES + 1)) {
                response.close();
                return error(request, 502);
            }
            ResponseBody image = cache.save(request.url().encodedPath(), response.header("Last-Modified"), body);
            if (image == null) {
                response.close();
                return error(request, 502);
            }
            Response.Builder result = response.newBuilder().body(image);
            if (image.contentLength() != body.contentLength()) {
                result.removeHeader("Content-Range").header("Content-Length", Long.toString(image.contentLength()));
            }
            return result.build();
        } catch (IOException exception) {
            response.close();
            throw exception;
        }
    }
}
