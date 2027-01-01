package net.dorokhov.pony2;

import android.content.Context;
import android.database.sqlite.SQLiteException;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import okhttp3.CacheControl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

import java.io.IOException;
import java.util.concurrent.TimeUnit;

/**
 * Reconciles the signed-in server's image files without starting the WebView.
 * A skipped run leaves the cache intact until the next daily check.
 */
public final class ImageCacheCleanupWorker extends Worker {

    static final String WORK_NAME = "image-cache-cleanup";
    private final OkHttpClient client = new OkHttpClient.Builder()
            .followRedirects(false)
            .callTimeout(1, TimeUnit.MINUTES)
            .build();

    public ImageCacheCleanupWorker(@NonNull Context context, @NonNull WorkerParameters parameters) {
        super(context, parameters);
    }

    static void schedule(Context context) {
        PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(ImageCacheCleanupWorker.class, 24, TimeUnit.HOURS)
                .setInitialDelay(24, TimeUnit.HOURS)
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build();
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, request);
    }

    @Override
    public @NonNull Result doWork() {
        PonySessionStore sessions = new PonySessionStore(getApplicationContext());
        PonySessionStore.Credentials credentials = sessions.load();
        if (credentials == null) {
            return Result.success();
        }
        try (PonyImageCache cache = new PonyImageCache(getApplicationContext(), credentials.origin())) {
            PonyImageCache.Snapshot before = cache.snapshot();
            if (!before.isEmpty() && !isStopped()) {
                PonyImageCache.Snapshot candidates = before.missingFrom(fetchIds(credentials));
                sessions.runIfCurrent(credentials, () -> {
                    if (!isStopped()) {
                        cache.remove(candidates);
                    }
                });
            }
        } catch (IOException | SQLiteException exception) {
            Log.w("ImageCacheCleanup", "Skipping image cleanup until the next scheduled check.", exception);
        }
        return Result.success();
    }

    private PonyImageIds fetchIds(PonySessionStore.Credentials credentials) throws IOException {
        Request request = new Request.Builder()
                .url(credentials.origin().newBuilder().encodedPath("/api/library/imageIds").build())
                .header("Authorization", "Bearer " + credentials.accessToken())
                .cacheControl(new CacheControl.Builder().noCache().noStore().build())
                .build();
        try (Response response = client.newCall(request).execute()) {
            ResponseBody body = response.body();
            MediaType type = body == null ? null : body.contentType();
            if (response.code() != 200 || type == null || !"application".equals(type.type()) || !"json".equals(type.subtype())) {
                throw new IOException("Image ID snapshot unavailable (HTTP " + response.code() + ").");
            }
            return PonyImageIds.read(body.charStream());
        }
    }

    @Override
    public void onStopped() {
        client.dispatcher().cancelAll();
    }
}
