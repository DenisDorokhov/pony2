package net.dorokhov.pony2;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import androidx.annotation.Nullable;
import okhttp3.HttpUrl;

import java.util.Map;
import java.util.regex.Pattern;

/**
 * Keeps the active sign-in across process restarts independently of the offline response cache.
 * The dedicated preferences file is saved and deleted off the UI thread.
 */
final class PonySessionStore {

    record Credentials(HttpUrl origin, String userId, String accessToken) {}

    private static final Pattern ORIGIN = Pattern.compile("https?://[^/\\\\?#@\\s]+/?", Pattern.CASE_INSENSITIVE);
    private static final String PREFERENCES = "pony-session";
    private static final Object SESSION_LOCK = new Object();
    private final Context context;

    PonySessionStore(Context context) {
        this.context = context.getApplicationContext();
    }

    private SharedPreferences preferences() {
        return context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
    }

    boolean save(Credentials credentials) {
        synchronized (SESSION_LOCK) {
            return preferences().edit().clear()
                    .putString("origin", credentials.origin().toString())
                    .putString("userId", credentials.userId())
                    .putString("accessToken", credentials.accessToken())
                    .commit();
        }
    }

    @Nullable Credentials load() {
        Map<String, ?> values = preferences().getAll();
        if (!(values.get("origin") instanceof String value) ||
                !(values.get("userId") instanceof String userId) || userId.trim().isEmpty() ||
                !(values.get("accessToken") instanceof String accessToken) || accessToken.trim().isEmpty()) {
            return null;
        }
        HttpUrl origin = parseOrigin(value);
        return origin == null ? null : new Credentials(origin, userId, accessToken);
    }

    static @Nullable HttpUrl parseOrigin(String value) {
        // Check the original path before OkHttp can normalize e.g. /api/.. to the root.
        return ORIGIN.matcher(value).matches() ? HttpUrl.parse(value) : null;
    }

    boolean delete() {
        synchronized (SESSION_LOCK) {
            try {
                return context.deleteSharedPreferences(PREFERENCES);
            } catch (RuntimeException exception) {
                Log.e("PonySessionStore", "Could not delete the session file.", exception);
                return false;
            }
        }
    }

    /**
     * Serialize the final local cleanup with sign-out and server changes across
     * store instances. Network requests must finish before taking this lock.
     */
    void runIfCurrent(Credentials credentials, Runnable action) {
        synchronized (SESSION_LOCK) {
            if (credentials.equals(load())) {
                action.run();
            }
        }
    }
}
