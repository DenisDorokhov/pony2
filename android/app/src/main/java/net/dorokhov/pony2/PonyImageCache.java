package net.dorokhov.pony2;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteException;
import android.util.Log;
import androidx.annotation.Nullable;
import okhttp3.Headers;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.ResponseBody;
import okio.BufferedSource;
import okio.Okio;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.SequenceInputStream;
import java.nio.file.Files;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/**
 * The server directory identifies the library. The canonical image path contains
 * the kind, size and ID, without credentials or WebView query parameters.
 */
final class PonyImageCache implements AutoCloseable {

    private static final String TAG = "PonyImageCache";
    // Both clients use the same files. Hold the lock only while accessing the index and opening files.
    private static final Object INDEX_LOCK = new Object();
    private static final Set<File> DOWNLOADS = new HashSet<>();
    final HttpUrl origin;
    private final PonyCacheDatabase database;

    PonyImageCache(Context context, HttpUrl origin) {
        this.origin = origin;
        database = new PonyCacheDatabase(context, origin);
    }

    private record Entry(File file, String contentType, long length, @Nullable String lastModified) {
        @Nullable ResponseBody open() {
            try {
                return ResponseBody.create(Okio.buffer(Okio.source(Files.newInputStream(file.toPath()))), MediaType.get(contentType), length);
            } catch (IOException exception) {
                Log.w(TAG, "Could not open the cached image.", exception);
                return null;
            }
        }
    }

    @Nullable String lastModified(String path) {
        synchronized (INDEX_LOCK) {
            Entry entry = lookup(path);
            return entry == null ? null : entry.lastModified();
        }
    }

    private @Nullable Entry lookup(String path) {
        try (Cursor cursor = database.open().rawQuery(
                "SELECT fileName, contentType, length, lastModified FROM images WHERE requestKey = ?", new String[]{path})) {
            if (cursor.moveToFirst()) {
                File file = new File(database.directory(), cursor.getString(0));
                if (file.isFile() && file.length() == cursor.getLong(2)) {
                    return new Entry(file, cursor.getString(1), cursor.getLong(2), cursor.getString(3));
                }
            }
        } catch (SQLiteException exception) {
            Log.w(TAG, "Could not read the image index.", exception);
        }
        return null;
    }

    @Nullable ResponseBody read(String path) {
        // Open the file before another session can replace it. The stream stays valid after unlink.
        synchronized (INDEX_LOCK) {
            Entry entry = lookup(path);
            return entry == null ? null : entry.open();
        }
    }

    /**
     * Stream the download into a separate file without holding the index lock. The old
     * file remains visible until a single SQLite write publishes the new file and headers.
     * Only network reads may throw to the connectivity monitor. A local failure returns
     * the original stream where possible, or null if the downloaded bytes are inaccessible.
     */
    @Nullable ResponseBody save(String path, @Nullable String lastModified, ResponseBody body) throws IOException {
        File pending;
        try {
            pending = createFile();
        } catch (IOException | SQLiteException exception) {
            Log.w(TAG, "Could not create an image file.", exception);
            return body;
        }
        Entry published = null;
        try {
            long downloaded = download(body.source(), pending);
            if (downloaded < 0) {
                return continueDownload(pending, body);
            }
            body.close();
            if (body.contentLength() >= 0 && body.contentLength() != downloaded) {
                throw new IOException("Incomplete image body.");
            }
            if (downloaded == 0 || pending.length() != downloaded) {
                return null;
            }
            Entry fresh = new Entry(pending, body.contentType().toString(), downloaded, lastModified);
            synchronized (INDEX_LOCK) {
                published = publish(path, fresh);
                return published == null ? fresh.open() : published.open();
            }
        } finally {
            synchronized (INDEX_LOCK) {
                DOWNLOADS.remove(pending);
                if (published == null || !published.file().equals(pending)) {
                    discard(pending);
                }
            }
        }
    }

    private File createFile() throws IOException {
        synchronized (INDEX_LOCK) {
            database.open();
            File file = File.createTempFile("image-", ".bin", database.directory());
            DOWNLOADS.add(file);
            return file;
        }
    }

    /**
     * Count bytes read from the network independently of the file length. A failed
     * disk write returns -1 and leaves the unread part of the stream available.
     */
    private static long download(BufferedSource source, File file) throws IOException {
        FileOutputStream output;
        try {
            output = new FileOutputStream(file);
        } catch (IOException exception) {
            Log.w(TAG, "Could not open the image for writing.", exception);
            return -1;
        }
        long written = 0;
        try {
            while (!source.exhausted()) {
                long count = source.getBuffer().size();
                try {
                    source.getBuffer().copyTo(output);
                } catch (IOException exception) {
                    Log.w(TAG, "Could not write the complete image.", exception);
                    source.skip(file.length() - written);
                    return -1;
                }
                source.skip(count);
                written += count;
            }
        } finally {
            try {
                output.close();
            } catch (IOException exception) {
                Log.w(TAG, "Could not close the image file.", exception);
                written = -1;
            }
        }
        return written;
    }

    private static @Nullable ResponseBody continueDownload(File pending, ResponseBody body) {
        if (pending.length() == 0) {
            return body;
        }
        try {
            SequenceInputStream input = new SequenceInputStream(Files.newInputStream(pending.toPath()), body.byteStream());
            return ResponseBody.create(Okio.buffer(Okio.source(input)), body.contentType(), body.contentLength());
        } catch (IOException exception) {
            Log.w(TAG, "Could not read the partially saved image.", exception);
            return null;
        }
    }

    private @Nullable Entry publish(String path, Entry fresh) {
        try {
            SQLiteDatabase db = database.open();
            Entry previous = lookup(path);
            if (previous != null && isOlder(fresh.lastModified(), previous.lastModified())) {
                return previous;
            }
            db.execSQL("""
                    INSERT OR REPLACE INTO images (requestKey, fileName, contentType, length, lastModified, updatedAt)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """, new Object[]{path, fresh.file().getName(), fresh.contentType(), fresh.length(),
                    fresh.lastModified(), System.currentTimeMillis()});
            if (previous != null) {
                discard(previous.file());
            }
            return fresh;
        } catch (SQLiteException exception) {
            Log.w(TAG, "Could not cache the image.", exception);
            return null;
        }
    }

    private static boolean isOlder(@Nullable String next, @Nullable String current) {
        if (next == null || current == null) {
            return false;
        }
        Date nextDate = Headers.of("Last-Modified", next).getDate("Last-Modified");
        Date currentDate = Headers.of("Last-Modified", current).getDate("Last-Modified");
        return nextDate != null && currentDate != null && nextDate.before(currentDate);
    }

    private static void discard(File file) {
        if (!file.delete()) {
            Log.w(TAG, "Could not remove an unused image file.");
        }
    }

    /**
     * Each download has a unique file name, even when the path and Last-Modified
     * stay the same. Keep those names to identify the versions seen before the GET.
     */
    record Snapshot(Map<String, String> images, Set<String> orphans) {
        boolean isEmpty() {
            return images.isEmpty() && orphans.isEmpty();
        }

        Snapshot missingFrom(PonyImageIds ids) {
            Map<String, String> missing = new HashMap<>();
            images.forEach((path, name) -> {
                if (ids.isMissing(path)) {
                    missing.put(path, name);
                }
            });
            return new Snapshot(missing, orphans);
        }
    }

    Snapshot snapshot() {
        synchronized (INDEX_LOCK) {
            SQLiteDatabase db = database.open();
            Set<String> orphans = new HashSet<>();
            File[] files = database.directory().listFiles((dir, name) -> name.startsWith("image-") && name.endsWith(".bin"));
            if (files != null) {
                for (File file : files) {
                    if (!DOWNLOADS.contains(file)) {
                        orphans.add(file.getName());
                    }
                }
            }
            Map<String, String> images = new HashMap<>();
            try (Cursor cursor = db.rawQuery("SELECT requestKey, fileName FROM images", null)) {
                while (cursor.moveToNext()) {
                    images.put(cursor.getString(0), cursor.getString(1));
                    orphans.remove(cursor.getString(1));
                }
            }
            return new Snapshot(images, orphans);
        }
    }

    /**
     * Commit the index changes before unlinking any files. A failed index read
     * rolls back the entire cleanup. Existing readers keep their open streams.
     */
    void remove(Snapshot candidates) {
        if (candidates.isEmpty()) {
            return;
        }
        Set<String> unused = new HashSet<>(candidates.orphans());
        synchronized (INDEX_LOCK) {
            SQLiteDatabase db = database.open();
            db.beginTransaction();
            try {
                candidates.images().forEach((path, name) -> {
                    if (db.delete("images", "requestKey = ? AND fileName = ?", new String[]{path, name}) == 1) {
                        unused.add(name);
                    }
                });
                try (Cursor cursor = db.rawQuery("SELECT fileName FROM images", null)) {
                    while (cursor.moveToNext()) {
                        unused.remove(cursor.getString(0));
                    }
                }
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
        }
        for (String name : unused) {
            File file = new File(database.directory(), name);
            if (file.isFile()) {
                discard(file);
            }
        }
    }

    @Override
    public void close() {
        synchronized (INDEX_LOCK) {
            database.close();
        }
    }
}
