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

/**
 * The server directory identifies the library. The canonical image path contains
 * the kind, size and ID, without credentials or WebView query parameters.
 */
final class PonyImageCache implements AutoCloseable {

    private static final String TAG = "PonyImageCache";
    // Both clients use the same files. Hold the lock only while accessing the index and opening files.
    private static final Object INDEX_LOCK = new Object();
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
            if (published == null || !published.file().equals(pending)) {
                discard(pending);
            }
        }
    }

    private File createFile() throws IOException {
        synchronized (INDEX_LOCK) {
            database.open();
            return File.createTempFile("image-", ".bin", database.directory());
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

    @Override
    public void close() {
        synchronized (INDEX_LOCK) {
            database.close();
        }
    }
}
