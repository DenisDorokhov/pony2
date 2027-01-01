package net.dorokhov.pony2;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteException;
import android.util.Log;
import androidx.annotation.Nullable;
import okhttp3.HttpUrl;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.UnaryOperator;
import java.util.stream.Stream;

/**
 * Stores complete application/json response bodies for one normalized server origin. An empty user ID
 * identifies shared library data. The first read or write opens the database off the UI thread.
 */
final class PonyJsonCache implements AutoCloseable {

    static final String ARTIST_SONGS = "/api/library/artistSongs/";
    private static final String BY_ALBUM = ARTIST_SONGS + "byAlbum/";
    private static final int CHUNK_BYTES = 512 * 1024;
    private static final Map<Group, Pending> IN_FLIGHT = new HashMap<>();

    private record Group(UUID serverId, String userId, String path) {}
    private record Entry(long sequence, @Nullable byte[] body) {}

    private static final class Pending {
        int active;
        long started;
        final Map<String, Entry> latest = new HashMap<>();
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
        return new Request(userId, requestKey);
    }

    /**
     * Overlapping requests for the same entry share the newest successful response, even
     * across sessions and failed disk writes. The last request releases the in-memory copy.
     */
    final class Request implements AutoCloseable {
        private final String key;
        private final Group group;
        private final Pending pending;
        private final long sequence;

        private Request(String userId, String key) {
            this.key = key;
            // A request by album only identifies its artist once the response arrives.
            group = new Group(serverId, userId, key.startsWith(ARTIST_SONGS) ? ARTIST_SONGS : key);
            synchronized (IN_FLIGHT) {
                pending = IN_FLIGHT.computeIfAbsent(group, ignored -> new Pending());
                pending.active++;
                sequence = ++pending.started;
            }
        }

        @Nullable byte[] read() {
            synchronized (pending) {
                Entry entry = pending.latest.get(key);
                if (entry != null) {
                    return entry.body();
                }
                try {
                    return readFromDisk(group.userId(), key);
                } catch (SQLiteException exception) {
                    Log.w("PonyJsonCache", "Could not read the cached response.", exception);
                    return null;
                }
            }
        }

        byte[] save(byte[] body) {
            if (key.startsWith(ARTIST_SONGS)) {
                return saveDiscography(body);
            }
            return replace(key, body, null);
        }

        private byte[] saveDiscography(byte[] body) {
            try {
                JSONObject songs = new JSONObject(new String(body, StandardCharsets.UTF_8));
                String artistId = songs.getJSONObject("artist").getJSONObject("artist").getString("id");
                JSONArray albums = songs.getJSONArray("albumSongs");
                List<String> albumIds = new ArrayList<>(albums.length());
                for (int i = 0; i < albums.length(); i++) {
                    albumIds.add(albums.getJSONObject(i).getJSONObject("album").getJSONObject("album").getString("id"));
                }
                return replace(ARTIST_SONGS + artistId, body, albumIds);
            } catch (JSONException exception) {
                Log.w("PonyJsonCache", "Could not index the discography.", exception);
                return body;
            }
        }

        private byte[] replace(String path, byte[] body, @Nullable List<String> albumIds) {
            synchronized (pending) {
                Entry current = pending.latest.get(path);
                if (current != null && sequence < current.sequence()) {
                    return current.body() == null ? body : current.body();
                }
                store(path, body, albumIds);
                return body;
            }
        }

        /**
         * Apply a successful edit only to a previously downloaded list. Serialize the entire
         * read-modify-write with other changes to this entry, including native playback events.
         */
        void update(UnaryOperator<byte[]> transform) {
            synchronized (pending) {
                byte[] current = read();
                if (current != null) {
                    byte[] updated = transform.apply(current);
                    if (updated != null) {
                        store(key, updated, null);
                    }
                }
            }
        }

        void delete() {
            synchronized (pending) {
                store(key, null, null);
            }
        }

        private void store(String path, @Nullable byte[] body, @Nullable List<String> albumIds) {
            Entry current = pending.latest.get(path);
            pending.latest.put(path, new Entry(current == null ? sequence : Math.max(current.sequence(), sequence), body));
            try {
                writeToDisk(group.userId(), path, body, albumIds);
            } catch (SQLiteException exception) {
                Log.w("PonyJsonCache", "Could not cache the response.", exception);
            }
        }

        @Override
        public void close() {
            synchronized (IN_FLIGHT) {
                if (--pending.active == 0) {
                    IN_FLIGHT.remove(group, pending);
                }
            }
        }
    }

    private synchronized @Nullable byte[] readFromDisk(String userId, String key) {
        if (closed) {
            return null;
        }
        SQLiteDatabase db = open();
        // A complete library can exceed CursorWindow capacity. Keep all slices in one snapshot.
        db.beginTransactionNonExclusive();
        try {
            if (key.startsWith(BY_ALBUM)) {
                try (Cursor cursor = db.rawQuery("SELECT artistId FROM albumArtists WHERE albumId = ?",
                        new String[]{key.substring(BY_ALBUM.length())})) {
                    if (!cursor.moveToFirst()) {
                        return null;
                    }
                    key = ARTIST_SONGS + cursor.getString(0);
                }
            }
            byte[] body = null;
            int offset = 0;
            do {
                try (Cursor cursor = db.rawQuery(
                        "SELECT length(body), substr(body, ?, " + CHUNK_BYTES + ") FROM responses WHERE userId = ? AND requestKey = ?",
                        new String[]{Integer.toString(offset + 1), userId, key})) {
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
                db.execSQL("CREATE TABLE IF NOT EXISTS albumArtists (albumId TEXT PRIMARY KEY, artistId TEXT NOT NULL)");
                db.execSQL("CREATE INDEX IF NOT EXISTS albumsByArtist ON albumArtists (artistId)");
                database = db;
            } catch (SQLiteException exception) {
                db.close();
                throw exception;
            }
        }
        return database;
    }

    private synchronized void writeToDisk(String userId, String key, @Nullable byte[] body, @Nullable List<String> albumIds) {
        if (closed) {
            return;
        }
        SQLiteDatabase db = open();
        if (body == null) {
            db.delete("responses", "userId = ? AND requestKey = ?", new String[]{userId, key});
            return;
        }
        if (albumIds == null) {
            saveResponse(db, userId, key, body);
            return;
        }
        String artistId = key.substring(ARTIST_SONGS.length());
        db.beginTransaction();
        try {
            saveResponse(db, userId, key, body);
            db.delete("albumArtists", "artistId = ?", new String[]{artistId});
            for (String albumId : albumIds) {
                db.execSQL("INSERT OR REPLACE INTO albumArtists (albumId, artistId) VALUES (?, ?)",
                        new Object[]{albumId, artistId});
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    private static void saveResponse(SQLiteDatabase db, String userId, String key, byte[] body) {
        db.execSQL("""
                INSERT OR REPLACE INTO responses (userId, requestKey, body, contentType, updatedAt)
                VALUES (?, ?, ?, 'application/json', ?)
                """, new Object[]{userId, key, body, System.currentTimeMillis()});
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
