package net.dorokhov.pony2;

import android.content.Context;
import android.os.Handler;
import androidx.annotation.Nullable;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.exoplayer.source.ProgressiveMediaSource;
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy;
import com.getcapacitor.JSObject;
import okhttp3.CacheControl;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.ConnectionPool;
import okhttp3.CookieJar;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import okio.BufferedSink;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.function.BiConsumer;

/**
 * Binds media and library requests to one signed-in server. All callbacks that change playback
 * are delivered on the player's looper, including failures and cancellations.
 */
@UnstableApi
final class PlaybackSession {

    private static final int MAX_HISTORY_ENTRIES = 300;
    private static final MediaType JSON = MediaType.get("application/json");
    private final Context context;
    private final Handler handler;
    private final OkHttpClient client;
    private final PonyImageCache imageCache;
    private final OkHttpClient artworkClient;
    private final OkHttpClient historyClient;
    private final ProgressiveMediaSource.Factory sources;
    final HttpUrl origin;
    final String userId;
    volatile @Nullable String accessToken;

    PlaybackSession(Context context, Handler handler, PonySessionStore.Credentials credentials) {
        this.context = context.getApplicationContext();
        this.handler = handler;
        origin = credentials.origin();
        userId = credentials.userId();
        accessToken = credentials.accessToken();
        client = new OkHttpClient.Builder()
                .cookieJar(CookieJar.NO_COOKIES)
                .addNetworkInterceptor(chain -> {
                    String token = this.accessToken;
                    if (token == null) {
                        throw new IOException("Playback session has ended");
                    }
                    Request request = chain.request();
                    Request.Builder outgoing = request.newBuilder().removeHeader("Authorization").removeHeader("Cookie");
                    if (origin.scheme().equals(request.url().scheme()) && origin.host().equals(request.url().host()) &&
                            origin.port() == request.url().port()) {
                        outgoing.header("Authorization", "Bearer " + token);
                    }
                    return chain.proceed(outgoing.build());
                })
                .build();
        imageCache = new PonyImageCache(context, origin);
        artworkClient = client.newBuilder().addInterceptor(new PonyImageInterceptor(imageCache, null)).build();
        // A stale keep-alive socket can lose a history POST that cannot safely be replayed.
        historyClient = client.newBuilder().connectionPool(new ConnectionPool(0, 1, TimeUnit.SECONDS)).build();
        sources = new ProgressiveMediaSource.Factory(new OkHttpDataSource.Factory(client))
                .setLoadErrorHandlingPolicy(new DefaultLoadErrorHandlingPolicy() {
                    @Override
                    public long getRetryDelayMsFor(LoadErrorInfo error) {
                        if (error.exception instanceof HttpDataSource.InvalidResponseCodeException response &&
                                response.responseCode == 401) {
                            return C.TIME_UNSET;
                        }
                        return super.getRetryDelayMsFor(error);
                    }
                });
    }

    MediaSource mediaSource(PlaybackSong song) {
        String album = song.album().optString("name");
        if (!album.isEmpty() && song.album().optInt("year") > 0) {
            album += " (" + song.album().optInt("year") + ")";
        }
        MediaMetadata metadata = new MediaMetadata.Builder()
                .setTitle(song.song().optString("name"))
                .setArtist(song.song().optString("artistName", song.artist().optString("name")))
                .setAlbumTitle(album)
                .build();
        MediaItem item = new MediaItem.Builder()
                .setMediaId(song.occurrenceId())
                .setUri(origin.newBuilder().addPathSegments("api/file/audio").addPathSegment(song.id()).build().toString())
                .setMediaMetadata(metadata)
                .build();
        return sources.createMediaSource(item);
    }

    @Nullable Call loadArtwork(PlaybackSong song, boolean offline, BiConsumer<Call, byte[]> callback) {
        String artworkId = song.album().optString("artworkId");
        if (artworkId.isEmpty()) {
            return null;
        }
        HttpUrl url = origin.newBuilder().addPathSegments("api/file/artwork/large").addPathSegment(artworkId).build();
        Request.Builder builder = new Request.Builder().url(url);
        if (offline) {
            builder.cacheControl(CacheControl.FORCE_CACHE);
        }
        Call request = artworkClient.newCall(builder.build());
        request.enqueue(new Callback() {
            @Override
            public void onFailure(Call call, IOException exception) {
                // Playback and text metadata remain available without a cover.
            }

            @Override
            public void onResponse(Call call, Response response) throws IOException {
                try (Response artworkResponse = response) {
                    ResponseBody body = artworkResponse.body();
                    if (artworkResponse.code() != 200 || body == null ||
                            body.source().request(PonyImageInterceptor.MAX_ARTWORK_BYTES + 1)) {
                        return;
                    }
                    byte[] image = body.source().readByteArray();
                    handler.post(() -> callback.accept(call, image));
                }
            }
        });
        return request;
    }

    Call getSongs(List<String> songIds, BiConsumer<Call, List<PlaybackSong>> callback) {
        return requestSongs("api/library/songs/fetchByIds", new JSONArray(songIds).toString(), callback);
    }

    Call getRandomSongs(List<PlaybackSong> queue, int count, BiConsumer<Call, List<PlaybackSong>> callback) {
        Set<String> genreIds = new LinkedHashSet<>();
        for (PlaybackSong song : queue) {
            genreIds.add(song.song().optString("genreId"));
        }
        JSObject request = new JSObject().put("count", count).put("genreIds", new JSONArray(genreIds));
        if (!queue.isEmpty()) {
            request.put("lastArtistId", queue.get(0).artist().optString("id"));
        }
        return requestSongs("api/library/fetchRandomSongs", request.toString(), callback);
    }

    private Call requestSongs(String path, String json, BiConsumer<Call, List<PlaybackSong>> callback) {
        Call request = client.newCall(new Request.Builder().url(origin.newBuilder().addPathSegments(path).build())
                .post(RequestBody.create(json, JSON)).build());
        request.enqueue(new Callback() {
            @Override
            public void onFailure(Call call, IOException exception) {
                handler.post(() -> callback.accept(call, null));
            }

            @Override
            public void onResponse(Call call, Response response) {
                try (Response songResponse = response) {
                    ResponseBody body = songResponse.body();
                    if (songResponse.isSuccessful() && body != null) {
                        List<PlaybackSong> songs = PlaybackSong.parse(new JSONArray(body.string()));
                        handler.post(() -> callback.accept(call, songs));
                        return;
                    }
                } catch (IOException | JSONException exception) {
                    // A failed lookup must be distinguishable from a successful empty result.
                }
                handler.post(() -> callback.accept(call, null));
            }
        });
        return request;
    }

    void addSongToHistory(String id) {
        HttpUrl url = origin.newBuilder().addPathSegments("api/history").addPathSegment(id).build();
        // A replay of this POST would insert a second history record.
        RequestBody body = new RequestBody() {
            @Override
            public @Nullable MediaType contentType() {
                return null;
            }

            @Override
            public long contentLength() {
                return 0;
            }

            @Override
            public boolean isOneShot() {
                return true;
            }

            @Override
            public void writeTo(BufferedSink sink) {
            }
        };
        historyClient.newCall(new Request.Builder().url(url).post(body).build()).enqueue(new Callback() {
            @Override
            public void onFailure(Call call, IOException exception) {
                // An ambiguous result must not trigger another submission.
            }

            @Override
            public void onResponse(Call call, Response response) throws IOException {
                try (Response historyResponse = response) {
                    ResponseBody body = historyResponse.body();
                    if (historyResponse.code() != 200 || body == null) {
                        return;
                    }
                    String entry = body.string();
                    if (accessToken == null) {
                        return;
                    }
                    try (PonyJsonCache cache = new PonyJsonCache(context, origin);
                         PonyJsonCache.Request history = cache.request(userId, "/api/history")) {
                        history.update(cached -> addHistoryEntry(cached, entry));
                    }
                }
            }
        });
    }

    /**
     * Keep the server's newest 300 plays without fetching the full history after every song.
     * A concurrent GET may already include this play, and POST responses can arrive out of order.
     */
    private static @Nullable byte[] addHistoryEntry(byte[] cached, String entry) {
        try {
            JSONObject history = new JSONObject(new String(cached, StandardCharsets.UTF_8));
            JSONObject added = new JSONObject(entry);
            String id = added.getString("id");
            String creationDate = added.getString("creationDate");
            JSONArray songs = history.getJSONArray("songs");
            List<JSONObject> updated = new ArrayList<>();
            int position = 0;
            for (int i = 0; i < songs.length(); i++) {
                JSONObject previous = songs.getJSONObject(i);
                if (id.equals(previous.getString("id"))) {
                    return null;
                }
                if (previous.getString("creationDate").compareTo(creationDate) > 0) {
                    position++;
                }
                updated.add(previous);
            }
            updated.add(position, added);
            if (updated.size() > MAX_HISTORY_ENTRIES) {
                updated.remove(MAX_HISTORY_ENTRIES);
            }
            history.put("songs", new JSONArray(updated));
            JSONObject statistics = history.getJSONObject("statistics");
            statistics.put("totalCount", statistics.getLong("totalCount") + 1);
            return history.toString().getBytes(StandardCharsets.UTF_8);
        } catch (JSONException exception) {
            return null;
        }
    }

    void close() {
        accessToken = null;
        client.dispatcher().cancelAll();
        client.dispatcher().executorService().execute(imageCache::close);
        client.connectionPool().evictAll();
    }
}
