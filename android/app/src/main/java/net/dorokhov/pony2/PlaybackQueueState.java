package net.dorokhov.pony2;

import android.content.Context;
import android.os.Handler;
import android.util.AtomicFile;
import android.util.Log;
import androidx.annotation.Nullable;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.function.BiConsumer;
import java.util.function.Consumer;

/**
 * Saves the selected occurrence by index, so two copies of a song can be restored independently.
 * A single worker orders reads and writes even when a service is recreated during a save.
 */
record PlaybackQueueState(List<String> queueSongIds, @Nullable List<String> originalQueueSongIds,
                          int currentIndex, long positionMs, String mode) {

    private static final Executor FILES = Executors.newSingleThreadExecutor();
    private static final String TAG = "PonyPlayback";

    static String resolveQueueStateFileName(String origin, String userId) {
        return "playback-" + UUID.nameUUIDFromBytes((origin + "\n" + userId).getBytes(StandardCharsets.UTF_8)) + ".json";
    }

    static void loadQueueState(Context context, String fileName, Handler handler, BiConsumer<PlaybackQueueState, Exception> callback) {
        FILES.execute(() -> {
            AtomicFile file = new AtomicFile(new File(context.getFilesDir(), fileName));
            try {
                JSONObject state = new JSONObject(new String(file.readFully(), StandardCharsets.UTF_8));
                PlaybackQueueState snapshot = new PlaybackQueueState(
                        songIds(state.getJSONArray("queueSongIds")),
                        state.has("originalQueueSongIds") ? songIds(state.getJSONArray("originalQueueSongIds")) : null,
                        state.getInt("currentIndex"), state.optLong("positionMs"), state.getString("mode"));
                handler.post(() -> callback.accept(snapshot, null));
            } catch (FileNotFoundException exception) {
                // A new server or user has no saved queue.
                handler.post(() -> callback.accept(null, null));
            } catch (IOException | JSONException exception) {
                Log.w(TAG, "Could not read the saved playback queue");
                handler.post(() -> callback.accept(null, exception));
            }
        });
    }

    private static List<String> songIds(JSONArray values) throws JSONException {
        List<String> result = new ArrayList<>(values.length());
        for (int i = 0; i < values.length(); i++) {
            result.add(values.getString(i));
        }
        return result;
    }

    void storeState(Context context, String fileName) {
        FILES.execute(() -> {
            AtomicFile file = new AtomicFile(new File(context.getFilesDir(), fileName));
            FileOutputStream stream = null;
            try {
                JSONObject state = new JSONObject()
                        .put("queueSongIds", new JSONArray(queueSongIds))
                        .put("currentIndex", currentIndex)
                        .put("positionMs", positionMs)
                        .put("mode", mode);
                if (originalQueueSongIds != null) {
                    state.put("originalQueueSongIds", new JSONArray(originalQueueSongIds));
                }
                stream = file.startWrite();
                stream.write(state.toString().getBytes(StandardCharsets.UTF_8));
                file.finishWrite(stream);
            } catch (IOException | JSONException exception) {
                file.failWrite(stream);
                Log.w(TAG, "Could not save the playback queue");
            }
        });
    }

    static void afterPendingWrites(Handler handler, Runnable action) {
        FILES.execute(() -> handler.post(action));
    }

    static void deleteAll(Context context, Consumer<Boolean> complete) {
        // Closing the player can enqueue a final save. Delete on the same worker after that save.
        FILES.execute(() -> {
            File[] files = context.getFilesDir().listFiles((directory, name) -> name.startsWith("playback-") &&
                    (name.endsWith(".json") || name.endsWith(".json.bak") || name.endsWith(".json.new")));
            if (files == null) {
                complete.accept(false);
                return;
            }
            boolean deleted = true;
            for (File file : files) {
                deleted &= file.delete();
            }
            complete.accept(deleted);
        });
    }
}
