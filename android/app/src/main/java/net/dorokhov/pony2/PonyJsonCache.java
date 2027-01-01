package net.dorokhov.pony2;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteException;
import android.util.Log;
import androidx.annotation.Nullable;
import okhttp3.HttpUrl;

import java.io.File;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Stream;

/**
 * Stores complete application/json response bodies for one normalized server origin. An empty user ID
 * identifies shared library data. The first read or write opens the database off the UI thread.
 */
final class PonyJsonCache implements AutoCloseable {

    private static final int CHUNK_BYTES = 512 * 1024;
    private static final Map<Key, Pending> IN_FLIGHT = new HashMap<>();

    private record Key(UUID serverId, String userId, String requestKey) {}

    private static final class Pending {
        int active;
        long started;
        long latest;
        @Nullable byte[] body;
    }

    private final Context context;
    private final UUID serverId;
    private @Nullable SQLiteDatabase database;
    private boolean closed;

    PonyJsonCache(Context context, HttpUrl origin) {
        this.context = context.getApplicationContext();
        serverId = UUID.nameUUIDFromBytes(origin.toString().getBytes(StandardCharsets.UTF_8));
    }

    Request request(String userId, String requestKey) {
        return new Request(new Key(serverId, userId, requestKey));
    }

    /**
     * Overlapping requests for the same entry share the newest successful response, even
     * across sessions and failed disk writes. The last request releases the in-memory copy.
     */
    final class Request implements AutoCloseable {
        private final Key key;
        private final Pending pending;
        private final long sequence;

        private Request(Key key) {
            this.key = key;
            synchronized (IN_FLIGHT) {
                pending = IN_FLIGHT.computeIfAbsent(key, ignored -> new Pending());
                pending.active++;
                sequence = ++pending.started;
            }
        }

        @Nullable byte[] read() {
            synchronized (pending) {
                if (pending.body != null) {
                    return pending.body;
                }
                try {
                    return readFromDisk(key);
                } catch (SQLiteException exception) {
                    Log.w("PonyJsonCache", "Could not read the cached response.", exception);
                    return null;
                }
            }
        }

        byte[] save(byte[] body) {
            synchronized (pending) {
                if (pending.body != null && sequence < pending.latest) {
                    return pending.body;
                }
                pending.latest = sequence;
                pending.body = body;
                try {
                    writeToDisk(key, body);
                } catch (SQLiteException exception) {
                    Log.w("PonyJsonCache", "Could not cache the response.", exception);
                }
                return body;
            }
        }

        @Override
        public void close() {
            synchronized (IN_FLIGHT) {
                if (--pending.active == 0) {
                    IN_FLIGHT.remove(key, pending);
                }
            }
        }
    }

    private synchronized @Nullable byte[] readFromDisk(Key key) {
        if (closed) {
            return null;
        }
        SQLiteDatabase db = open();
        // A complete library can exceed CursorWindow capacity. Keep all slices in one snapshot.
        db.beginTransactionNonExclusive();
        try {
            byte[] body = null;
            int offset = 0;
            do {
                try (Cursor cursor = db.rawQuery(
                        "SELECT length(body), substr(body, ?, " + CHUNK_BYTES + ") FROM responses WHERE userId = ? AND requestKey = ?",
                        new String[]{Integer.toString(offset + 1), key.userId(), key.requestKey()})) {
                    if (!cursor.moveToFirst()) {
                        return null;
                    }
                    // SQLite returns NULL for substr() of a zero-length BLOB.
                    if (cursor.getInt(0) == 0) {
                        return new byte[0];
                    }
                    byte[] chunk = cursor.getBlob(1);
                    if (body == null) {
                        if (chunk.length == cursor.getInt(0)) {
                            return chunk;
                        }
                        body = new byte[cursor.getInt(0)];
                    }
                    System.arraycopy(chunk, 0, body, offset, chunk.length);
                    offset += chunk.length;
                }
            } while (offset < body.length);
            return body;
        } finally {
            db.endTransaction();
        }
    }

    private SQLiteDatabase open() {
        if (database == null) {
            File directory = new File(context.getFilesDir(), "offline/" + serverId);
            if (!directory.mkdirs() && !directory.isDirectory()) {
                throw new SQLiteException("Could not create the offline cache directory.");
            }
            SQLiteDatabase db = SQLiteDatabase.openOrCreateDatabase(new File(directory, "cache.db"), null);
            try {
                db.execSQL("""
                        CREATE TABLE IF NOT EXISTS responses (
                            userId TEXT NOT NULL, requestKey TEXT NOT NULL, body BLOB NOT NULL,
                            contentType TEXT NOT NULL, updatedAt INTEGER NOT NULL,
                            PRIMARY KEY (userId, requestKey)
                        )
                        """);
                database = db;
            } catch (SQLiteException exception) {
                db.close();
                throw exception;
            }
        }
        return database;
    }

    private synchronized void writeToDisk(Key key, byte[] body) {
        if (!closed) {
            open().execSQL("""
                    INSERT OR REPLACE INTO responses (userId, requestKey, body, contentType, updatedAt)
                    VALUES (?, ?, ?, 'application/json', ?)
                    """, new Object[]{key.userId(), key.requestKey(), body, System.currentTimeMillis()});
        }
    }

    @Override
    public synchronized void close() {
        closed = true;
        if (database != null) {
            database.close();
            database = null;
        }
    }

    static boolean deleteAll(Context context) {
        synchronized (IN_FLIGHT) {
            IN_FLIGHT.clear();
        }
        Path directory = context.getFilesDir().toPath().resolve("offline");
        if (Files.notExists(directory)) {
            return true;
        }
        try (Stream<Path> paths = Files.walk(directory)) {
            for (Path path : paths.sorted(Comparator.reverseOrder()).toArray(Path[]::new)) {
                Files.deleteIfExists(path);
            }
            return true;
        } catch (IOException | UncheckedIOException exception) {
            return false;
        }
    }
}
