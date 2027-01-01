package net.dorokhov.pony2;

import android.content.Context;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteException;
import androidx.annotation.Nullable;
import okhttp3.HttpUrl;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

/**
 * Opens the same private database for all caches of one server. Each owner serializes
 * access to its connection and closes it independently of the WebView or player.
 */
final class PonyCacheDatabase implements AutoCloseable {

    final UUID serverId;
    private final Context context;
    private @Nullable SQLiteDatabase database;
    private boolean closed;

    PonyCacheDatabase(Context context, HttpUrl origin) {
        this.context = context.getApplicationContext();
        serverId = UUID.nameUUIDFromBytes(origin.toString().getBytes(StandardCharsets.UTF_8));
    }

    File directory() {
        return new File(context.getFilesDir(), "offline/" + serverId);
    }

    SQLiteDatabase open() {
        if (closed) {
            throw new SQLiteException("The offline cache has been closed.");
        }
        if (database == null) {
            File directory = directory();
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
                db.execSQL("""
                        CREATE TABLE IF NOT EXISTS images (
                            requestKey TEXT PRIMARY KEY, fileName TEXT NOT NULL, contentType TEXT NOT NULL,
                            length INTEGER NOT NULL, lastModified TEXT, updatedAt INTEGER NOT NULL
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

    @Override
    public void close() {
        closed = true;
        if (database != null) {
            database.close();
            database = null;
        }
    }
}
