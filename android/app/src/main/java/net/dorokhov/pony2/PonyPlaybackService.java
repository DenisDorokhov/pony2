package net.dorokhov.pony2;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Bundle;
import android.os.Process;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.exoplayer.source.ProgressiveMediaSource;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;
import androidx.media3.session.SessionCommand;
import androidx.media3.session.SessionCommands;
import androidx.media3.session.SessionError;
import androidx.media3.session.SessionResult;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.CookieJar;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Owns the Android player and its authenticated transport independently of the WebView.
 */
@UnstableApi
public class PonyPlaybackService extends MediaSessionService implements MediaSession.Callback, Player.Listener {

    static final String OPEN_PLAYBACK = "net.dorokhov.pony2.OPEN_PLAYBACK";
    static final SessionCommand CONFIGURE = new SessionCommand("pony.configure", Bundle.EMPTY);
    static final SessionCommand CLEAR_SESSION = new SessionCommand("pony.clearSession", Bundle.EMPTY);
    static final SessionCommand START_QUEUE = new SessionCommand("pony.startQueue", Bundle.EMPTY);
    static final SessionCommand STOP_QUEUE = new SessionCommand("pony.stopQueue", Bundle.EMPTY);
    private static final long MAX_ARTWORK_BYTES = 2L * 1024 * 1024;
    private static final Player.Commands SYSTEM_COMMANDS = new Player.Commands.Builder()
            .addAll(Player.COMMAND_PLAY_PAUSE, Player.COMMAND_STOP, Player.COMMAND_PREPARE,
                    Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM, Player.COMMAND_SEEK_TO_DEFAULT_POSITION,
                    Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
                    Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
                    Player.COMMAND_SEEK_BACK, Player.COMMAND_SEEK_FORWARD,
                    Player.COMMAND_GET_CURRENT_MEDIA_ITEM, Player.COMMAND_GET_TIMELINE, Player.COMMAND_GET_METADATA)
            .build();

    private final Map<String, HttpUrl> artworkUrls = new HashMap<>();
    private ExoPlayer player;
    private MediaSession mediaSession;
    private OkHttpClient httpClient;
    private @Nullable Credentials credentials;
    private @Nullable Call artworkCall;
    private boolean taskRemoved;

    @Override
    public void onCreate() {
        super.onCreate();
        httpClient = new OkHttpClient.Builder()
                .cookieJar(CookieJar.NO_COOKIES)
                .addNetworkInterceptor(chain -> {
                    Request request = chain.request();
                    Credentials owner = request.tag(Credentials.class);
                    String token = owner == null ? null : owner.accessToken;
                    if (token == null) {
                        throw new IOException("Playback session has ended");
                    }
                    Request.Builder outgoing = request.newBuilder()
                            .removeHeader("Authorization")
                            .removeHeader("Cookie");
                    if (sameOrigin(owner.origin, request.url())) {
                        outgoing.header("Authorization", "Bearer " + token);
                    }
                    return chain.proceed(outgoing.build());
                })
                .build();
        player = new ExoPlayer.Builder(this)
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA)
                        .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
                .setHandleAudioBecomingNoisy(true)
                .build();
        player.addListener(this);
        Intent openPlayer = new Intent(this, MainActivity.class).setAction(OPEN_PLAYBACK);
        PendingIntent sessionActivity = PendingIntent.getActivity(this, 0, openPlayer, PendingIntent.FLAG_IMMUTABLE);
        mediaSession = new MediaSession.Builder(this, player)
                .setCallback(this)
                .setSessionActivity(sessionActivity)
                .build();
    }

    private static boolean sameOrigin(HttpUrl origin, HttpUrl url) {
        return origin.scheme().equals(url.scheme()) && origin.host().equals(url.host()) && origin.port() == url.port();
    }

    @Override
    public @Nullable MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return taskRemoved ? null : mediaSession;
    }

    @Override
    public ListenableFuture<MediaSession.ConnectionResult> onConnectAsync(
            MediaSession session, MediaSession.ControllerInfo controller) {
        MediaSession.ConnectionResult.AcceptedResultBuilder permissions =
                new MediaSession.ConnectionResult.AcceptedResultBuilder();
        if (controller.getUid() == Process.myUid() && controller.getPackageName().equals(getPackageName()) &&
                !session.isMediaNotificationController(controller)) {
            permissions.setAvailableSessionCommands(new SessionCommands.Builder()
                    .add(CONFIGURE).add(CLEAR_SESSION).add(START_QUEUE).add(STOP_QUEUE).build())
                    .setAvailablePlayerCommands(MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS);
        } else if (session.isMediaNotificationController(controller) || controller.isTrusted()) {
            permissions.setAvailableSessionCommands(SessionCommands.EMPTY).setAvailablePlayerCommands(SYSTEM_COMMANDS);
        } else {
            return Futures.immediateFuture(MediaSession.ConnectionResult.reject());
        }
        return Futures.immediateFuture(permissions.build());
    }

    @Override
    public ListenableFuture<SessionResult> onCustomCommand(MediaSession session, MediaSession.ControllerInfo controller,
                                                          SessionCommand command, Bundle args) {
        if (taskRemoved || controller.getUid() != Process.myUid() || !controller.getPackageName().equals(getPackageName())) {
            return Futures.immediateFuture(new SessionResult(SessionError.ERROR_PERMISSION_DENIED));
        }
        try {
            if (command.equals(CONFIGURE)) {
                configure(args);
            } else if (command.equals(CLEAR_SESSION)) {
                clearSession();
            } else if (command.equals(START_QUEUE)) {
                startQueue(args);
            } else if (command.equals(STOP_QUEUE)) {
                stopQueue();
            } else {
                return Futures.immediateFuture(new SessionResult(SessionError.ERROR_NOT_SUPPORTED));
            }
            return Futures.immediateFuture(new SessionResult(SessionResult.RESULT_SUCCESS));
        } catch (IllegalArgumentException | JSONException exception) {
            return Futures.immediateFuture(new SessionResult(SessionError.ERROR_BAD_VALUE));
        } catch (IllegalStateException exception) {
            return Futures.immediateFuture(new SessionResult(SessionError.ERROR_INVALID_STATE));
        }
    }

    private void configure(Bundle args) {
        String originValue = args.getString("origin", "");
        String userId = args.getString("userId", "");
        String token = args.getString("accessToken", "");
        HttpUrl origin = HttpUrl.parse(originValue);
        if (origin == null || !origin.encodedPath().equals("/") || origin.query() != null ||
                origin.fragment() != null || hasUserInfo(origin) || userId.trim().isEmpty() || token.trim().isEmpty()) {
            throw new IllegalArgumentException("Invalid playback credentials");
        }
        if (credentials != null && credentials.origin.equals(origin) && credentials.userId.equals(userId)) {
            credentials.accessToken = token;
            return;
        }
        clearSession();
        credentials = new Credentials(origin, userId, token);
    }

    private static boolean hasUserInfo(HttpUrl url) {
        return !url.username().isEmpty() || !url.password().isEmpty();
    }

    private void clearSession() {
        if (credentials != null) {
            credentials.accessToken = null;
            credentials = null;
        }
        stopQueue();
    }

    private void stopQueue() {
        cancelArtwork();
        artworkUrls.clear();
        httpClient.dispatcher().cancelAll();
        player.setPlayWhenReady(false);
        player.stop();
        player.clearMediaItems();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private void cancelArtwork() {
        if (artworkCall != null) {
            artworkCall.cancel();
            artworkCall = null;
        }
    }

    private void startQueue(Bundle args) throws JSONException {
        Credentials owner = credentials;
        if (owner == null) {
            throw new IllegalStateException("Sign-in required");
        }
        JSONArray tracks = new JSONArray(args.getString("tracks", "[]"));
        if (tracks.length() < 2) {
            throw new IllegalArgumentException("At least two tracks are required");
        }
        Call.Factory calls = request -> newCall(owner, request);
        ProgressiveMediaSource.Factory sources = new ProgressiveMediaSource.Factory(new OkHttpDataSource.Factory(calls));
        List<MediaSource> queue = new ArrayList<>();
        Map<String, HttpUrl> covers = new HashMap<>();
        for (int index = 0; index < tracks.length(); index++) {
            JSONObject track = tracks.getJSONObject(index);
            String occurrence = UUID.randomUUID().toString();
            MediaMetadata metadata = new MediaMetadata.Builder()
                    .setTitle(track.getString("title"))
                    .setArtist(track.getString("artist"))
                    .setAlbumTitle(track.getString("album"))
                    .build();
            MediaItem item = new MediaItem.Builder()
                    .setMediaId(occurrence)
                    .setUri(trackUrl(owner, track.getString("audioPath")).toString())
                    .setMediaMetadata(metadata)
                    .build();
            queue.add(sources.createMediaSource(item));
            if (track.has("artworkPath")) {
                covers.put(occurrence, trackUrl(owner, track.getString("artworkPath")));
            }
        }
        // Start the service while the app is visible so task removal is delivered even during the first load.
        startService(new Intent(this, PonyPlaybackService.class));
        cancelArtwork();
        httpClient.dispatcher().cancelAll();
        artworkUrls.clear();
        artworkUrls.putAll(covers);
        player.setRepeatMode(Player.REPEAT_MODE_ALL);
        player.setMediaSources(queue);
        player.prepare();
        player.play();
    }

    private Call newCall(Credentials owner, Request request) {
        return httpClient.newCall(request.newBuilder().tag(Credentials.class, owner).build());
    }

    private static HttpUrl trackUrl(Credentials owner, String path) {
        HttpUrl url = owner.origin.resolve(path);
        if (url == null || !sameOrigin(owner.origin, url) || hasUserInfo(url) ||
                url.query() != null || url.fragment() != null) {
            throw new IllegalArgumentException("Invalid playback URL");
        }
        return url;
    }

    @Override
    public void onMediaItemTransition(@Nullable MediaItem item, int reason) {
        cancelArtwork();
        Credentials owner = credentials;
        HttpUrl url = item == null ? null : artworkUrls.get(item.mediaId);
        if (owner == null || item == null || url == null || item.mediaMetadata.artworkData != null) {
            return;
        }
        artworkCall = newCall(owner, new Request.Builder().url(url).build());
        artworkCall.enqueue(new Callback() {
            @Override
            public void onFailure(Call call, IOException exception) {
                // Text metadata and playback remain available when a cover cannot be fetched.
            }

            @Override
            public void onResponse(Call call, Response response) throws IOException {
                try (Response artworkResponse = response) {
                    ResponseBody body = artworkResponse.body();
                    if (!artworkResponse.isSuccessful() || body == null || body.source().request(MAX_ARTWORK_BYTES + 1)) {
                        return;
                    }
                    byte[] image = body.source().readByteArray();
                    ContextCompat.getMainExecutor(PonyPlaybackService.this)
                            .execute(() -> applyArtwork(call, owner, item.mediaId, image));
                }
            }
        });
    }

    private void applyArtwork(Call call, Credentials owner, String occurrence, byte[] image) {
        MediaItem current = player.getCurrentMediaItem();
        if (call != artworkCall || owner != credentials || current == null || !current.mediaId.equals(occurrence)) {
            return;
        }
        artworkCall = null;
        MediaMetadata metadata = current.mediaMetadata.buildUpon()
                .setArtworkData(image, MediaMetadata.PICTURE_TYPE_FRONT_COVER).build();
        player.replaceMediaItem(player.getCurrentMediaItemIndex(), current.buildUpon().setMediaMetadata(metadata).build());
    }

    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        taskRemoved = true;
        MediaItem item = player.getCurrentMediaItem();
        if (credentials != null && item != null && item.localConfiguration != null) {
            getSharedPreferences("pony-playback", MODE_PRIVATE).edit()
                    .putString("origin", credentials.origin.toString())
                    .putString("userId", credentials.userId)
                    .putString("trackPath", item.localConfiguration.uri.getPath())
                    .putLong("positionMs", player.getCurrentPosition())
                    .apply();
        }
        clearSession();
        pauseAllPlayersAndStopSelf();
    }

    @Override
    public void onDestroy() {
        taskRemoved = true;
        if (credentials != null) {
            credentials.accessToken = null;
            credentials = null;
        }
        cancelArtwork();
        httpClient.dispatcher().cancelAll();
        httpClient.connectionPool().evictAll();
        player.removeListener(this);
        mediaSession.release();
        player.release();
        super.onDestroy();
    }

    private static final class Credentials {
        private final HttpUrl origin;
        private final String userId;
        private volatile @Nullable String accessToken;

        private Credentials(HttpUrl origin, String userId, String accessToken) {
            this.origin = origin;
            this.userId = userId;
            this.accessToken = accessToken;
        }
    }
}
