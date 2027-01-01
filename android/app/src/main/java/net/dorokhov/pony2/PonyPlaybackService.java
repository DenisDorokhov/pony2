package net.dorokhov.pony2;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Handler;
import android.os.Process;
import android.os.SystemClock;
import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingSimpleBasePlayer;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.common.util.Util;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;
import androidx.media3.session.SessionCommands;
import com.getcapacitor.JSObject;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;
import okhttp3.Call;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;
import java.util.stream.Collectors;

/**
 * Owns Pony's queue on the player looper. ExoPlayer loads just the selected occurrence so edits
 * never interrupt its audio and all transitions follow the same rules as the mobile web player.
 */
@UnstableApi
public class PonyPlaybackService extends MediaSessionService implements MediaSession.Callback, Player.Listener {

    static final String OPEN_PLAYBACK = "net.dorokhov.pony2.OPEN_PLAYBACK";
    private static final int RANDOM_SONGS_COUNT = 20;
    private static final int CHECKPOINT_MS = 5_000;
    private static final Player.Commands SYSTEM_COMMANDS = new Player.Commands.Builder()
            .addAll(Player.COMMAND_PLAY_PAUSE, Player.COMMAND_STOP, Player.COMMAND_PREPARE,
                    Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM, Player.COMMAND_SEEK_TO_DEFAULT_POSITION,
                    Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
                    Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
                    Player.COMMAND_SEEK_BACK, Player.COMMAND_SEEK_FORWARD,
                    Player.COMMAND_GET_CURRENT_MEDIA_ITEM, Player.COMMAND_GET_TIMELINE, Player.COMMAND_GET_METADATA)
            .build();

    private enum PlaybackMode { NORMAL, REPEAT_ALL, REPEAT_ONE, SHUFFLE, RADIO }
    private enum PlaybackState { STOPPED, LOADING, ERROR, PLAYING, PAUSED, ENDED }

    record QueueTransfer(String id, int total, List<PlaybackSong> songs, Consumer<JSObject> sender) {
    }

    private static @Nullable PonyPlaybackService connected;
    private ExoPlayer player;
    private SessionPlayer sessionPlayer;
    private MediaSession mediaSession;
    private Handler handler;
    private @Nullable PlaybackSession session;
    private boolean started;
    private boolean taskRemoved;
    private int stopRequestId;
    private @Nullable Call artworkCall;
    private final Set<Consumer<JSObject>> listeners = new LinkedHashSet<>();
    private @Nullable PonyConnectivityPlugin connectivity;
    private final List<Consumer<Boolean>> restoreCallbacks = new ArrayList<>();
    private final Runnable tick = this::onProgress;
    private long lastCheckpoint;
    private boolean queueInitialized;
    private @Nullable PlaybackQueueState deferredQueue;
    private boolean queueChanged;
    private boolean appCommand;
    private boolean applyingBatch;
    private int currentIndex = -1;
    private @Nullable PlaybackSong loadedSong;
    private List<PlaybackSong> queue = new ArrayList<>();
    private PlaybackMode mode = PlaybackMode.NORMAL;
    private @Nullable List<PlaybackSong> originalQueue;
    private @Nullable Call randomSongsCall;

    @Override
    public void onCreate() {
        super.onCreate();
        player = new ExoPlayer.Builder(this)
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA)
                        .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
                .setHandleAudioBecomingNoisy(true)
                .build();
        handler = new Handler(player.getApplicationLooper());
        player.addListener(this);
        sessionPlayer = new SessionPlayer(player);
        Intent openPlayer = new Intent(this, MainActivity.class).setAction(OPEN_PLAYBACK);
        PendingIntent sessionActivity = PendingIntent.getActivity(this, 0, openPlayer, PendingIntent.FLAG_IMMUTABLE);
        mediaSession = new MediaSession.Builder(this, sessionPlayer)
                .setCallback(this)
                .setSessionActivity(sessionActivity)
                .build();
        connected = this;
    }

    @Override
    public @Nullable MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return taskRemoved ? null : mediaSession;
    }

    @Override
    public ListenableFuture<MediaSession.ConnectionResult> onConnectAsync(
            MediaSession mediaSession, MediaSession.ControllerInfo controller) {
        if (taskRemoved || (!mediaSession.isMediaNotificationController(controller) && !controller.isTrusted() &&
                (controller.getUid() != Process.myUid() || !controller.getPackageName().equals(getPackageName())))) {
            return Futures.immediateFuture(MediaSession.ConnectionResult.reject());
        }
        return Futures.immediateFuture(new MediaSession.ConnectionResult.AcceptedResultBuilder()
                .setAvailableSessionCommands(SessionCommands.EMPTY).setAvailablePlayerCommands(SYSTEM_COMMANDS).build());
    }

    /**
     * The app's bound MediaController keeps this service alive. Large queues and credentials
     * only cross the in-process bridge, outside the public session and Binder transaction limit.
     */
    static @Nullable PonyPlaybackService connected() {
        return connected;
    }

    void configureSession(PonySessionStore.Credentials credentials) {
        if (session != null && session.origin.equals(credentials.origin()) && session.userId.equals(credentials.userId())) {
            session.accessToken = credentials.accessToken();
            return;
        }
        clearSession();
        session = new PlaybackSession(this, handler, credentials);
    }

    void clearSession() {
        if (session != null) {
            storeState();
            session.close();
            session = null;
        }
        cancelRandomSongs();
        currentIndex = -1;
        queue = new ArrayList<>();
        originalQueue = null;
        mode = PlaybackMode.NORMAL;
        stopQueue();
        finishRestore(false);
        listeners.clear();
        connectivity = null;
    }

    private void stopQueue() {
        handler.removeCallbacks(tick);
        player.pause();
        player.stop();
        if (currentIndex < 0) {
            if (artworkCall != null) {
                artworkCall.cancel();
                artworkCall = null;
            }
            loadedSong = null;
            player.clearMediaItems();
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        started = false;
        int requestId = ++stopRequestId;
        if (!taskRemoved) {
            // Removing the current track can save the queue at the end of a command batch.
            handler.post(() -> stopAfterPendingWrites(requestId, this::stopSelf));
        }
    }

    private void stopAfterPendingWrites(int requestId, Runnable stop) {
        PlaybackQueueState.afterPendingWrites(handler, () -> {
            if (requestId == stopRequestId) {
                stop.run();
            }
        });
    }

    void attach(Consumer<JSObject> listener, PonyConnectivityPlugin connectivity, Consumer<Boolean> onRestore) {
        if (session == null) {
            onRestore.accept(false);
            return;
        }
        listeners.add(listener);
        this.connectivity = connectivity;
        if (queueInitialized) {
            // Reconnection reattaches the WebView. A cache hit already cleared artworkCall.
            if (loadedSong != null && artworkCall != null && artworkCall.request().cacheControl().onlyIfCached() &&
                    !connectivity.isOffline(session.origin)) {
                artworkCall.cancel();
                artworkCall = session.loadArtwork(loadedSong, false, this::applyArtwork);
            }
            listener.accept(snapshot(true));
            onRestore.accept(true);
            scheduleProgress();
            return;
        }
        restoreCallbacks.add(onRestore);
        if (restoreCallbacks.size() == 1) {
            restoreQueueState(session, connectivity);
        }
    }

    void detach(Consumer<JSObject> listener) {
        listeners.remove(listener);
        if (listeners.isEmpty()) {
            connectivity = null;
        }
    }

    private void finishRestore(boolean success) {
        queueInitialized = success;
        if (success || session == null) {
            deferredQueue = null;
            queueChanged = true;
            publishState();
        }
        completeAttachments(success);
    }

    private void completeAttachments(boolean success) {
        List<Consumer<Boolean>> callbacks = new ArrayList<>(restoreCallbacks);
        restoreCallbacks.clear();
        callbacks.forEach(callback -> callback.accept(success));
    }

    private void publishState() {
        publishState(null);
    }

    private void publishState(@Nullable QueueTransfer prepared) {
        sessionPlayer.refresh();
        if (!listeners.isEmpty()) {
            if (prepared != null && queue == prepared.songs() &&
                    listeners.size() == 1 && listeners.contains(prepared.sender())) {
                // Only the sender knows these details, and only if Shuffle or Radio did not rebuild the queue.
                JSONArray ids = new JSONArray();
                for (PlaybackSong song : queue) {
                    ids.put(song.occurrenceId());
                }
                prepared.sender().accept(snapshot(false).put("acceptedQueue", new JSObject()
                        .put("id", prepared.id()).put("occurrenceIds", ids)));
            } else {
                JSObject state = snapshot(queueChanged);
                listeners.forEach(listener -> listener.accept(state));
            }
        }
        queueChanged = false;
        scheduleProgress();
    }

    private JSObject snapshot(boolean includeQueue) {
        JSObject state = new JSObject()
                .put("currentIndex", currentIndex)
                .put("mode", mode.name())
                .put("state", currentPlaybackState().name())
                .put("positionMs", currentIndex < 0 ? 0 : player.getCurrentPosition())
                .put("durationMs", durationMs());
        if (includeQueue) {
            JSONArray songs = new JSONArray();
            for (PlaybackSong song : queue) {
                songs.put(new JSObject().put("occurrenceId", song.occurrenceId()).put("details", song.details()));
            }
            state.put("queue", songs);
        }
        return state;
    }

    private PlaybackState currentPlaybackState() {
        if (currentIndex < 0) {
            return PlaybackState.STOPPED;
        }
        if (player.getPlayerError() != null) {
            return PlaybackState.ERROR;
        }
        if (player.getPlaybackState() == Player.STATE_ENDED) {
            return PlaybackState.ENDED;
        }
        if (player.getPlaybackState() == Player.STATE_BUFFERING && player.getPlayWhenReady()) {
            return PlaybackState.LOADING;
        }
        return player.isPlaying() ? PlaybackState.PLAYING : PlaybackState.PAUSED;
    }

    private long durationMs() {
        if (currentIndex < 0 || loadedSong == null) {
            return 0;
        }
        return player.getDuration() > 0 ? player.getDuration() :
                Math.round(loadedSong.song().optDouble("duration", 0) * 1000);
    }

    private void scheduleProgress() {
        handler.removeCallbacks(tick);
        if (player.isPlaying()) {
            handler.postDelayed(tick, listeners.isEmpty() ? CHECKPOINT_MS : 250);
        }
    }

    private void onProgress() {
        if (SystemClock.elapsedRealtime() - lastCheckpoint >= CHECKPOINT_MS) {
            storeState();
        }
        if (!listeners.isEmpty()) {
            JSObject state = snapshot(false);
            listeners.forEach(listener -> listener.accept(state));
        }
        scheduleProgress();
    }

    void command(JSONArray commands, @Nullable QueueTransfer prepared) throws JSONException {
        if (session == null || taskRemoved || !restoreCallbacks.isEmpty()) {
            throw new IllegalStateException("Playback is unavailable");
        }
        appCommand = true;
        applyingBatch = commands.length() > 1;
        try {
            for (int i = 0; i < commands.length(); i++) {
                executeCommand(commands.getJSONObject(i), prepared);
            }
        } finally {
            // If a later edit targets a removed occurrence, still report earlier successful edits.
            // After a failed restore, a mode change on the empty queue cannot replace the saved queue.
            boolean newQueue = !queueInitialized && !queue.isEmpty();
            boolean save = applyingBatch || newQueue;
            appCommand = false;
            applyingBatch = false;
            if (newQueue) {
                deferredQueue = null;
                queueInitialized = true;
            }
            if (save) {
                storeState();
            }
            publishState(prepared);
        }
    }

    private void executeCommand(JSONObject args, @Nullable QueueTransfer prepared) throws JSONException {
        String action = args.getString("action");
        switch (action) {
            case "switchQueue" -> switchQueue(prepared != null ? prepared.songs() : PlaybackSong.parse(args.getJSONArray("songs")),
                    args.getInt("index"), args.optBoolean("play", true));
            case "createListQueue" -> createListQueue(PlaybackSong.parse(args.getJSONArray("songs")));
            case "switchListQueueTail" -> switchListQueueTail(PlaybackSong.parse(args.getJSONArray("songs")),
                    args.optInt("startIndex", 0));
            case "addListToQueue" -> addListToQueue(PlaybackSong.parse(args.getJSONArray("songs")), false);
            case "playListNext" -> addListToQueue(PlaybackSong.parse(args.getJSONArray("songs")), true);
            case "moveInQueue" -> moveInQueue(indexOf(args.getString("occurrenceId")),
                    indexOf(args.getString("targetOccurrenceId")));
            case "removeFromQueue" -> removeFromQueue(indexOf(args.getString("occurrenceId")));
            case "play" -> play(indexOf(args.getString("occurrenceId")));
            case "playOrPause" -> playOrPause();
            case "seek" -> seek(args.getDouble("progress"));
            case "setMode" -> setMode(PlaybackMode.valueOf(args.getString("mode")));
            case "switchToNextSong" -> switchToNextSong();
            case "rewindToBeginningOrSwitchToPreviousSong" -> rewindToBeginningOrSwitchToPreviousSong();
            default -> throw new IllegalArgumentException("Unknown playback action");
        }
    }

    private int indexOf(String occurrenceId) {
        for (int i = 0; i < queue.size(); i++) {
            if (queue.get(i).occurrenceId().equals(occurrenceId)) {
                return i;
            }
        }
        throw new IllegalArgumentException("This queue occurrence is no longer available");
    }

    private @Nullable PlaybackSong currentSong() {
        return currentIndex > -1 ? queue.get(currentIndex) : null;
    }

    private void setMode(PlaybackMode value) {
        if (mode != value) {
            mode = value;
            cancelRandomSongs();
            if (originalQueue != null && originalQueue.isEmpty()) {
                originalQueue = null;
            }
            if (mode == PlaybackMode.SHUFFLE) {
                shuffleQueue(originalQueue != null ? originalQueue : queue, null);
            }
            if (mode == PlaybackMode.RADIO) {
                shuffleQueue(originalQueue != null ? originalQueue : queue,
                        () -> fetchRandomSongs(queue, RANDOM_SONGS_COUNT - 1));
            }
            if (originalQueue != null && (mode == PlaybackMode.NORMAL || mode == PlaybackMode.REPEAT_ALL ||
                    mode == PlaybackMode.REPEAT_ONE)) {
                restoreOriginalQueue();
            }
            storeState();
        }
    }

    private void cancelRandomSongs() {
        if (randomSongsCall != null) {
            randomSongsCall.cancel();
            randomSongsCall = null;
        }
    }

    private void shuffleQueue(List<PlaybackSong> songs, @Nullable Runnable songFetcher) {
        originalQueue = new ArrayList<>(songs);
        queue = new ArrayList<>();
        queueChanged = true;
        if (!originalQueue.isEmpty()) {
            if (loadedSong != null) {
                queue.add(loadedSong);
                currentIndex = 0;
            }
            if (songFetcher != null) {
                cancelRandomSongs();
                songFetcher.run();
            } else {
                addRandomSongsToQueue(RANDOM_SONGS_COUNT - 1);
            }
        }
    }

    private void fetchRandomSongs(List<PlaybackSong> source, int count) {
        if (randomSongsCall != null || session == null) {
            return;
        }
        randomSongsCall = session.getRandomSongs(source, count, (call, songs) -> {
            if (call != randomSongsCall) {
                return;
            }
            randomSongsCall = null;
            if (songs != null && !songs.isEmpty()) {
                addFetchedRandomSongsToQueue(songs);
                storeState();
                addRandomSongsToQueueIfNeeded();
                publishState();
            }
        });
    }

    private void addFetchedRandomSongsToQueue(List<PlaybackSong> songs) {
        queue.addAll(songs);
        queueChanged = true;
    }

    private void restoreOriginalQueue() {
        PlaybackSong selected = currentSong();
        queue = new ArrayList<>(originalQueue);
        if (selected != null) {
            int currentSongIndex = -1;
            for (int i = 0; i < queue.size(); i++) {
                if (queue.get(i).id().equals(selected.id())) {
                    currentSongIndex = i;
                    break;
                }
            }
            if (currentSongIndex > -1) {
                currentIndex = currentSongIndex;
                if (queue.contains(selected) && queue.get(currentIndex) != selected) {
                    Collections.swap(queue, currentIndex, queue.indexOf(selected));
                } else {
                    queue.set(currentIndex, selected);
                }
            } else {
                queue.add(0, selected);
                currentIndex = 0;
            }
        }
        queueChanged = true;
        originalQueue = null;
    }

    private void addRandomSongsToQueue(int count) {
        if (originalQueue == null || originalQueue.isEmpty()) {
            return;
        }
        Set<String> used = queue.stream().map(PlaybackSong::id).collect(Collectors.toSet());
        List<PlaybackSong> shufflePool = shuffleUniqueSongs(originalQueue.stream()
                .filter(song -> !used.contains(song.id())).collect(Collectors.toList()));
        for (int i = 0; i < count; i++) {
            if (shufflePool.isEmpty()) {
                PlaybackSong lastSong = queue.isEmpty() ? null : queue.get(queue.size() - 1);
                shufflePool = shuffleUniqueSongs(originalQueue.stream()
                        .filter(song -> lastSong == null || !song.id().equals(lastSong.id())).collect(Collectors.toList()));
            }
            if (shufflePool.isEmpty()) {
                shufflePool = shuffleUniqueSongs(originalQueue);
            }
            queue.add(shufflePool.remove(shufflePool.size() - 1).newOccurrence());
        }
        queueChanged = true;
    }

    private List<PlaybackSong> shuffleUniqueSongs(List<PlaybackSong> songs) {
        List<PlaybackSong> result = new ArrayList<>();
        Set<String> songIds = new HashSet<>();
        for (PlaybackSong song : songs) {
            if (songIds.add(song.id())) {
                result.add(song);
            }
        }
        Collections.shuffle(result);
        return result;
    }

    private void restoreQueueState(PlaybackSession owner, PonyConnectivityPlugin connectivity) {
        String fileName = PlaybackQueueState.resolveQueueStateFileName(owner.origin.toString(), owner.userId);
        PlaybackQueueState.loadQueueState(getApplicationContext(), fileName, handler, (state, error) -> {
            if (owner != session) {
                return;
            }
            if (error != null) {
                finishRestore(false);
                return;
            }
            if (state == null) {
                mode = PlaybackMode.NORMAL;
                finishRestore(true);
                return;
            }
            try {
                mode = PlaybackMode.valueOf(state.mode());
            } catch (IllegalArgumentException exception) {
                finishRestore(false);
                return;
            }
            restoreQueueSongs(owner, state, connectivity.isOffline(owner.origin));
        });
    }

    private void restoreQueueSongs(PlaybackSession owner, PlaybackQueueState state, boolean offline) {
        List<String> allSongIds = new ArrayList<>(state.queueSongIds());
        if (state.originalQueueSongIds() != null) {
            allSongIds.addAll(state.originalQueueSongIds());
        }
        if (allSongIds.isEmpty()) {
            finishRestore(true);
            return;
        }
        if (offline) {
            // Until song details are available, additions edit the saved IDs directly.
            deferredQueue = state;
            completeAttachments(true);
            return;
        }
        owner.getSongs(allSongIds, (call, songs) -> {
            if (owner != session) {
                return;
            }
            if (songs == null) {
                finishRestore(false);
                return;
            }
            applyRestoredQueue(state, songs);
            finishRestore(true);
        });
    }

    private void applyRestoredQueue(PlaybackQueueState state, List<PlaybackSong> fetchedSongs) {
        Map<String, PlaybackSong> idToSong = new HashMap<>();
        for (PlaybackSong song : fetchedSongs) {
            idToSong.put(song.id(), song);
        }
        queue = restoreSongs(state.queueSongIds(), idToSong);
        if (state.originalQueueSongIds() != null) {
            originalQueue = restoreSongs(state.originalQueueSongIds(), idToSong);
        }
        if (!queue.isEmpty() && state.currentIndex() >= 0 && state.currentIndex() < state.queueSongIds().size() &&
                idToSong.containsKey(state.queueSongIds().get(state.currentIndex()))) {
            int switchToIndex = state.currentIndex();
            for (int i = 0; i < state.currentIndex(); i++) {
                if (!idToSong.containsKey(state.queueSongIds().get(i))) {
                    switchToIndex--;
                }
            }
            switchToIndex(switchToIndex, false, true);
            player.pause();
            if (state.positionMs() > 0) {
                player.seekTo(state.positionMs());
            }
        }
    }

    private List<PlaybackSong> restoreSongs(List<String> songIds, Map<String, PlaybackSong> idToSong) {
        List<PlaybackSong> songs = new ArrayList<>();
        for (String id : songIds) {
            PlaybackSong song = idToSong.get(id);
            if (song != null) {
                songs.add(song.newOccurrence());
            }
        }
        return songs;
    }

    private void switchQueue(List<PlaybackSong> songs, int index, boolean play) {
        if (index < 0 || index >= songs.size()) {
            throw new IllegalArgumentException("Invalid queue selection");
        }
        cancelRandomSongs();
        queue = songs;
        queueChanged = true;
        switchToIndex(index, play, false);
        if (mode == PlaybackMode.SHUFFLE) {
            shuffleQueue(queue, null);
        }
        if (mode == PlaybackMode.RADIO) {
            shuffleQueue(queue, () -> fetchRandomSongs(songs, RANDOM_SONGS_COUNT - 1));
        }
    }

    private @Nullable PlaybackSong switchToIndex(int index, boolean play, boolean addRandomSongsIfNeeded) {
        if (index < 0 || index >= queue.size()) {
            return null;
        }
        PlaybackSong song = queue.get(index);
        currentIndex = index;
        load(song, play);
        if (play) {
            session.addSongToHistory(song.id());
        }
        if (addRandomSongsIfNeeded) {
            addRandomSongsToQueueIfNeeded();
        }
        return song;
    }

    private void load(PlaybackSong song, boolean play) {
        if (play) {
            startPlaybackService();
        }
        loadedSong = song;
        player.setMediaSource(session.mediaSource(song));
        player.prepare();
        player.setPlayWhenReady(play);
        if (artworkCall != null) {
            artworkCall.cancel();
        }
        boolean offline = connectivity != null && connectivity.isOfflineInForeground(session.origin);
        artworkCall = session.loadArtwork(song, offline, this::applyArtwork);
    }

    private void startPlaybackService() {
        if (appCommand && !started && !taskRemoved) {
            // Request task-removal callbacks even while the first track is still loading.
            startService(new Intent(this, PonyPlaybackService.class));
            started = true;
        }
    }

    private void applyArtwork(Call call, byte[] image) {
        MediaItem current = player.getCurrentMediaItem();
        if (call != artworkCall || current == null || loadedSong == null ||
                !current.mediaId.equals(loadedSong.occurrenceId())) {
            return;
        }
        artworkCall = null;
        MediaMetadata metadata = current.mediaMetadata.buildUpon()
                .setArtworkData(image, MediaMetadata.PICTURE_TYPE_FRONT_COVER).build();
        player.replaceMediaItem(player.getCurrentMediaItemIndex(), current.buildUpon().setMediaMetadata(metadata).build());
    }

    private void addRandomSongsToQueueIfNeeded() {
        if (currentIndex >= 0 && currentIndex == queue.size() - 1) {
            if (mode == PlaybackMode.SHUFFLE) {
                addRandomSongsToQueue(RANDOM_SONGS_COUNT);
            }
            if (mode == PlaybackMode.RADIO) {
                fetchRandomSongs(queue, RANDOM_SONGS_COUNT);
            }
        }
    }

    private PlaybackSong removeFromQueue(int index) {
        PlaybackSong song = queue.get(index);
        if (currentIndex == index) {
            currentIndex = -1;
            stopQueue();
        } else if (currentIndex > index) {
            currentIndex--;
        }
        queue.remove(index);
        queueChanged = true;
        addRandomSongsToQueueIfNeeded();
        storeState();
        return song;
    }

    private PlaybackSong moveInQueue(int fromIndex, int toIndex) {
        if (currentIndex == fromIndex) {
            currentIndex = toIndex;
        } else if (toIndex <= currentIndex && currentIndex < fromIndex) {
            currentIndex++;
        } else if (fromIndex < currentIndex && currentIndex <= toIndex) {
            currentIndex--;
        }
        PlaybackSong fromSong = queue.remove(fromIndex);
        queue.add(toIndex, fromSong);
        queueChanged = true;
        addRandomSongsToQueueIfNeeded();
        storeState();
        return fromSong;
    }

    private void switchListQueueTail(List<PlaybackSong> songs, int startIndex) {
        List<PlaybackSong> queueTail = songs.subList(Math.max(0, Math.min(startIndex, songs.size())), songs.size());
        if (currentIndex > -1) {
            int selectedIndex = currentIndex;
            List<PlaybackSong> queueHead = new ArrayList<>(queue.subList(0, currentIndex + 1));
            setMode(PlaybackMode.NORMAL);
            queue = queueHead;
            queue.addAll(queueTail);
            currentIndex = selectedIndex;
            queueChanged = true;
            storeState();
        } else if (!queueTail.isEmpty()) {
            createListQueue(new ArrayList<>(queueTail));
        }
    }

    private void addListToQueue(List<PlaybackSong> songs, boolean playNext) {
        if (deferredQueue != null && queue.isEmpty()) {
            List<String> ids = new ArrayList<>(deferredQueue.queueSongIds());
            insertSongs(ids, deferredQueue.currentIndex(), songIds(songs), playNext);
            deferredQueue = new PlaybackQueueState(ids, deferredQueue.originalQueueSongIds(),
                    deferredQueue.currentIndex(), deferredQueue.positionMs(), deferredQueue.mode());
            storeState(deferredQueue);
            return;
        }
        insertSongs(queue, currentIndex, songs, playNext);
        queueChanged = true;
        storeState();
    }

    private static <T> void insertSongs(List<T> target, int currentIndex, List<T> songs, boolean playNext) {
        target.addAll(playNext && currentIndex >= 0 ? currentIndex + 1 : target.size(), songs);
    }

    private static List<String> songIds(List<PlaybackSong> songs) {
        return songs.stream().map(PlaybackSong::id).collect(Collectors.toList());
    }

    private void play(int index) {
        if (currentIndex == index && loadedSong != null) {
            load(loadedSong, true);
            session.addSongToHistory(loadedSong.id());
        } else {
            switchToIndex(index, true, true);
        }
    }

    private void playOrPause() {
        PlaybackState state = currentPlaybackState();
        if (state != PlaybackState.STOPPED) {
            if (state == PlaybackState.PLAYING) {
                player.pause();
            } else if (state == PlaybackState.ERROR && loadedSong != null) {
                load(loadedSong, true);
                session.addSongToHistory(loadedSong.id());
            } else {
                startPlaybackService();
                Util.handlePlayButtonAction(player);
            }
        }
    }

    private void seek(double progress) {
        PlaybackState state = currentPlaybackState();
        if (state == PlaybackState.PLAYING || state == PlaybackState.PAUSED || state == PlaybackState.ENDED) {
            seekToProgress(progress);
        }
    }

    private void seekToProgress(double progress) {
        if (currentPlaybackState() == PlaybackState.ENDED) {
            player.pause();
        }
        player.seekTo(Math.round(normalizeProgress(progress) * durationMs()));
    }

    private double normalizeProgress(double progress) {
        return Math.max(0, Math.min(1, progress));
    }

    private boolean hasPreviousSong() {
        return mode == PlaybackMode.NORMAL || mode == PlaybackMode.SHUFFLE || mode == PlaybackMode.RADIO ?
                currentIndex > 0 && !queue.isEmpty() : !queue.isEmpty();
    }

    private @Nullable PlaybackSong rewindToBeginningOrSwitchToPreviousSong() {
        PlaybackState state = currentPlaybackState();
        if (state == PlaybackState.PLAYING || state == PlaybackState.PAUSED) {
            if (!hasPreviousSong() || (mode == PlaybackMode.REPEAT_ONE && currentIndex == 0)) {
                seek(0);
                return loadedSong;
            }
            if (player.getCurrentPosition() > 3000) {
                seek(0);
                return loadedSong;
            }
        } else if (state == PlaybackState.ENDED) {
            playOrPause();
            return loadedSong;
        }
        if (hasPreviousSong()) {
            if (mode == PlaybackMode.REPEAT_ALL && currentIndex == 0) {
                return switchToIndex(queue.size() - 1, true, true);
            }
            return switchToIndex(currentIndex - 1, true, true);
        }
        return null;
    }

    private boolean hasNextSong() {
        return mode == PlaybackMode.REPEAT_ONE || mode == PlaybackMode.REPEAT_ALL ?
                !queue.isEmpty() : currentIndex + 1 < queue.size();
    }

    private @Nullable PlaybackSong switchToNextSong() {
        if (hasNextSong()) {
            return switch (mode) {
                case REPEAT_ALL -> switchToIndex(currentIndex >= queue.size() - 1 ? 0 : currentIndex + 1, true, true);
                case REPEAT_ONE -> switchToIndex(currentIndex, true, true);
                default -> switchToIndex(currentIndex + 1, true, true);
            };
        }
        return null;
    }

    @Override
    public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
        if (playWhenReady && !taskRemoved) {
            // Cancel a pending stop even if Play and Pause arrive in the same event batch.
            stopRequestId++;
        }
    }

    @Override
    public void onPlayerError(PlaybackException error) {
        setShowNotificationForIdlePlayer(SHOW_NOTIFICATION_FOR_IDLE_PLAYER_AFTER_STOP_OR_ERROR);
    }

    @Override
    public void onEvents(Player player, Player.Events events) {
        if (taskRemoved || session == null || !restoreCallbacks.isEmpty()) {
            return;
        }
        if (events.containsAny(Player.EVENT_PLAYBACK_STATE_CHANGED, Player.EVENT_PLAY_WHEN_READY_CHANGED,
                Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_POSITION_DISCONTINUITY, Player.EVENT_PLAYER_ERROR)) {
            handlePlaybackEvent(currentPlaybackState(), events.contains(Player.EVENT_PLAYBACK_STATE_CHANGED));
            publishState();
        }
    }

    private void handlePlaybackEvent(PlaybackState state, boolean playbackStateChanged) {
        if (state == PlaybackState.ENDED && playbackStateChanged && player.getPlayWhenReady()) {
            if (switchToNextSong() == null && mode == PlaybackMode.NORMAL) {
                switchToIndex(0, false, true);
                player.pause();
            }
            storeState();
        } else if (state == PlaybackState.LOADING || state == PlaybackState.PLAYING || state == PlaybackState.PAUSED) {
            storeState();
        }
    }

    private void storeState() {
        if (queueInitialized && session != null && !applyingBatch) {
            storeState(new PlaybackQueueState(songIds(queue), originalQueue == null ? null : songIds(originalQueue),
                    currentIndex, currentIndex < 0 || currentPlaybackState() == PlaybackState.ENDED ?
                    0 : player.getCurrentPosition(), mode.name()));
        }
    }

    private void storeState(PlaybackQueueState state) {
        state.storeState(getApplicationContext(),
                PlaybackQueueState.resolveQueueStateFileName(session.origin.toString(), session.userId));
        lastCheckpoint = SystemClock.elapsedRealtime();
    }

    private void createListQueue(List<PlaybackSong> songs) {
        if (songs.isEmpty()) {
            return;
        }
        setMode(PlaybackMode.NORMAL);
        queue = songs;
        queueChanged = true;
        currentIndex = 0;
        PlaybackSong firstSong = queue.get(0);
        if (loadedSong == null || !firstSong.id().equals(loadedSong.id())) {
            load(firstSong, true);
            session.addSongToHistory(firstSong.id());
        } else {
            queue.set(0, loadedSong);
        }
        storeState();
    }

    /**
     * Advertises Pony's navigation even with one item in ExoPlayer. Android may send either
     * variant of the Next and Previous commands, including while playback is paused.
     */
    private final class SessionPlayer extends ForwardingSimpleBasePlayer {

        private SessionPlayer(Player player) {
            super(player);
        }

        private void refresh() {
            invalidateState();
        }

        @Override
        protected State getState() {
            State state = super.getState();
            Commands.Builder commands = state.availableCommands.buildUpon();
            if (currentIndex >= 0) {
                commands.addAll(COMMAND_SEEK_TO_PREVIOUS, COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM);
                if (hasNextSong()) {
                    commands.addAll(COMMAND_SEEK_TO_NEXT, COMMAND_SEEK_TO_NEXT_MEDIA_ITEM);
                }
            }
            return state.buildUpon().setAvailableCommands(commands.build()).build();
        }

        @Override
        protected ListenableFuture<?> handleSeek(int mediaItemIndex, long positionMs, int seekCommand) {
            switch (seekCommand) {
                case COMMAND_SEEK_TO_NEXT, COMMAND_SEEK_TO_NEXT_MEDIA_ITEM -> switchToNextSong();
                case COMMAND_SEEK_TO_PREVIOUS, COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM ->
                        rewindToBeginningOrSwitchToPreviousSong();
                default -> {
                    if (player.getPlaybackState() == Player.STATE_ENDED) {
                        player.pause();
                    }
                    return super.handleSeek(mediaItemIndex, positionMs, seekCommand);
                }
            }
            publishState();
            return Futures.immediateVoidFuture();
        }

        @Override
        protected ListenableFuture<?> handlePrepare() {
            // Keep the failed item identifiable until Play can record the intentional retry.
            return player.getPlayerError() == null ? super.handlePrepare() : Futures.immediateVoidFuture();
        }

        @Override
        protected ListenableFuture<?> handleSetPlayWhenReady(boolean playWhenReady) {
            if (playWhenReady && player.getPlayerError() != null && currentIndex >= 0) {
                playOrPause();
                return Futures.immediateVoidFuture();
            }
            return super.handleSetPlayWhenReady(playWhenReady);
        }

        @Override
        protected ListenableFuture<?> handleStop() {
            if (taskRemoved) {
                return Futures.immediateVoidFuture();
            }
            // Stop can leave the player in IDLE with its previous error still set.
            setShowNotificationForIdlePlayer(SHOW_NOTIFICATION_FOR_IDLE_PLAYER_NEVER);
            // A system Stop releases playback resources without removing the selected queue item.
            if (player.getPlaybackState() == Player.STATE_ENDED) {
                seekToProgress(0);
            }
            stopQueue();
            storeState();
            publishState();
            return Futures.immediateVoidFuture();
        }
    }

    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        taskRemoved = true;
        connected = null;
        clearSession();
        stopAfterPendingWrites(stopRequestId, this::pauseAllPlayersAndStopSelf);
    }

    @Override
    public void onDestroy() {
        taskRemoved = true;
        connected = null;
        clearSession();
        player.removeListener(this);
        mediaSession.release();
        player.release();
        super.onDestroy();
    }
}
