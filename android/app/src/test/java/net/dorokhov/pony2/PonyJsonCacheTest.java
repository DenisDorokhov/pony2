package net.dorokhov.pony2;

import android.content.Context;
import android.database.sqlite.SQLiteDatabase;
import okhttp3.HttpUrl;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 36)
public class PonyJsonCacheTest {

    private static final HttpUrl ORIGIN = HttpUrl.get("https://pony.example.org/");
    private static final String ARTISTS = "/api/library/artists";
    private static final String DISCOGRAPHY = "/api/library/artistSongs/a";
    private static final String BY_ALBUM = "/api/library/artistSongs/byAlbum/";
    private static final byte[] FIRST = "[{\"id\":1}]".getBytes(StandardCharsets.UTF_8);
    private static final byte[] SECOND = "[{\"id\":2}]".getBytes(StandardCharsets.UTF_8);
    private final Context context = RuntimeEnvironment.getApplication();

    @Test
    public void persistsResponsesAcrossReopensAndSeparatesServersAndUsers() {
        try (PonyJsonCache cache = new PonyJsonCache(context, ORIGIN)) {
            assertFalse(databaseFile().exists());
            assertNull(read(cache, "", ARTISTS));
            save(cache, "", ARTISTS, FIRST);
            save(cache, "alice", "/api/playlists", FIRST);
            save(cache, "bob", "/api/playlists", SECOND);
        }
        try (PonyJsonCache cache = new PonyJsonCache(context, HttpUrl.get("https://PONY.example.org:443"));
             PonyJsonCache other = new PonyJsonCache(context, HttpUrl.get("https://pony.example.org:8443"))) {
            assertArrayEquals(FIRST, read(cache, "", ARTISTS));
            assertArrayEquals(FIRST, read(cache, "alice", "/api/playlists"));
            assertArrayEquals(SECOND, read(cache, "bob", "/api/playlists"));
            assertNull(read(cache, "", "/api/playlists"));
            assertNull(read(other, "", ARTISTS));
            assertNull(read(other, "alice", "/api/playlists"));
        }
    }

    private static void save(PonyJsonCache cache, String userId, String requestKey, byte[] body) {
        try (PonyJsonCache.Request request = cache.request(userId, requestKey)) {
            assertArrayEquals(body, request.save(body));
        }
    }

    private static byte[] read(PonyJsonCache cache, String userId, String requestKey) {
        try (PonyJsonCache.Request request = cache.request(userId, requestKey)) {
            return request.read();
        }
    }

    private File databaseFile() {
        UUID serverId = UUID.nameUUIDFromBytes(ORIGIN.toString().getBytes(StandardCharsets.UTF_8));
        return new File(context.getFilesDir(), "offline/" + serverId + "/cache.db");
    }

    @Test
    public void resetDiscardsPendingCopiesWithoutMixingThemWithTheNextSession() {
        try (PonyJsonCache previous = new PonyJsonCache(context, ORIGIN);
             PonyJsonCache.Request pending = previous.request("", ARTISTS)) {
            save(previous, "", ARTISTS, FIRST);
            previous.close();
            assertTrue(PonyJsonCache.deleteAll(context));
            try (PonyJsonCache current = new PonyJsonCache(context, ORIGIN);
                 PonyJsonCache.Request active = current.request("", ARTISTS)) {
                assertNull(active.read());
                pending.save(FIRST);
                assertNull(read(current, "", ARTISTS));
                assertArrayEquals(SECOND, active.save(SECOND));
            }
        }
    }

    @Test
    public void keepsQueryValuesDistinct() {
        try (PonyJsonCache cache = new PonyJsonCache(context, ORIGIN)) {
            save(cache, "", "/api/library/search?query=a%26b", FIRST);
            save(cache, "", "/api/library/search?query=a", SECOND);
            assertArrayEquals(FIRST, read(cache, "", "/api/library/search?query=a%26b"));
            assertArrayEquals(SECOND, read(cache, "", "/api/library/search?query=a"));
        }
    }

    @Test
    public void updatesOnlyDownloadedEntriesAndKeepsConcurrentEdits() {
        try (PonyJsonCache cache = new PonyJsonCache(context, ORIGIN);
             PonyJsonCache.Request older = cache.request("alice", "/api/history")) {
            older.update(body -> FIRST);
            assertNull(older.read());
            save(cache, "alice", "/api/history", FIRST);
            older.update(body -> {
                assertArrayEquals(FIRST, body);
                return SECOND;
            });
            older.update(body -> null);
            assertArrayEquals(SECOND, older.read());
        }
        try (PonyJsonCache cache = new PonyJsonCache(context, ORIGIN)) {
            assertArrayEquals(SECOND, read(cache, "alice", "/api/history"));
        }
    }

    @Test
    public void lateGetCannotRecreateADeletedPlaylist() {
        String path = "/api/playlists/mix";
        try (PonyJsonCache cache = new PonyJsonCache(context, ORIGIN)) {
            save(cache, "alice", path, FIRST);
            save(cache, "bob", path, SECOND);
            try (PonyJsonCache.Request pending = cache.request("alice", path);
                 PonyJsonCache.Request deletion = cache.request("alice", path)) {
                deletion.delete();
                pending.save(FIRST);
                assertNull(pending.read());
            }
            assertNull(read(cache, "alice", path));
            assertArrayEquals(SECOND, read(cache, "bob", path));
        }
    }

    @Test
    public void ordersOverlappingDiscographyResponsesByArtistEvenOnFirstAlbumLookup() {
        byte[] current = discography("recent");
        try (PonyJsonCache cache = new PonyJsonCache(context, ORIGIN);
             PonyJsonCache.Request older = cache.request("", BY_ALBUM + "old")) {
            save(cache, "", DISCOGRAPHY, current);
            assertArrayEquals(current, older.save(discography("old")));
        }
        try (PonyJsonCache cache = new PonyJsonCache(context, ORIGIN)) {
            assertArrayEquals(current, read(cache, "", DISCOGRAPHY));
            assertArrayEquals(current, read(cache, "", BY_ALBUM + "recent"));
            assertNull(read(cache, "", BY_ALBUM + "old"));
        }
    }

    private static byte[] discography(String albumId) {
        return ("""
                {"artist":{"artist":{"id":"a"}},"albumSongs":[{"album":{"album":{"id":"%s"}}}]}
                """).formatted(albumId).getBytes(StandardCharsets.UTF_8);
    }

    @Test
    public void rollsBackBothDiscographyAndLinksWhenIndexUpdateFails() {
        try (PonyJsonCache cache = new PonyJsonCache(context, ORIGIN)) {
            save(cache, "", DISCOGRAPHY, discography("old"));
            try (SQLiteDatabase database = SQLiteDatabase.openOrCreateDatabase(databaseFile(), null)) {
                database.execSQL("CREATE TRIGGER failLink BEFORE INSERT ON albumArtists BEGIN SELECT RAISE(ABORT, 'full'); END");
            }
            save(cache, "", DISCOGRAPHY, discography("new"));
            assertArrayEquals(discography("old"), read(cache, "", DISCOGRAPHY));
            assertArrayEquals(discography("old"), read(cache, "", BY_ALBUM + "old"));
            assertNull(read(cache, "", BY_ALBUM + "new"));
        }
    }

    @Test
    public void readsBodiesLargerThanACursorWindowWithoutSplittingUtf8Characters() {
        byte[] body = ("[\"" + "音".repeat(1500000) + "\"]").getBytes(StandardCharsets.UTF_8);
        try (PonyJsonCache cache = new PonyJsonCache(context, ORIGIN)) {
            save(cache, "", ARTISTS, body);
            assertArrayEquals(body, read(cache, "", ARTISTS));
        }
    }

    @Test
    public void sharesOrderingAcrossSessionsOnlyWhileRequestsOverlap() {
        try (PonyJsonCache cache = new PonyJsonCache(context, ORIGIN);
             PonyJsonCache concurrent = new PonyJsonCache(context, ORIGIN);
             PonyJsonCache.Request older = cache.request("", ARTISTS)) {
            save(concurrent, "", ARTISTS, SECOND);
            assertArrayEquals(SECOND, older.save(FIRST));
        }
        try (PonyJsonCache cache = new PonyJsonCache(context, ORIGIN)) {
            assertArrayEquals(SECOND, read(cache, "", ARTISTS));
            save(cache, "", ARTISTS, FIRST);
            assertArrayEquals(FIRST, read(cache, "", ARTISTS));
        }
    }

    @Test
    public void keepsOverlappingRequestsForDifferentCacheKeysIndependent() {
        try (PonyJsonCache cache = new PonyJsonCache(context, ORIGIN);
             PonyJsonCache other = new PonyJsonCache(context, HttpUrl.get("https://other.example.org"));
             PonyJsonCache.Request original = cache.request("", ARTISTS)) {
            save(other, "", ARTISTS, SECOND);
            save(cache, "alice", ARTISTS, SECOND);
            save(cache, "", "/api/library/genres", SECOND);
            assertArrayEquals(FIRST, original.save(FIRST));
        }
    }

    @Test
    public void failedReplacementSharesTheFreshResponseOnlyUntilTheLastPendingRequestFinishes() {
        try (PonyJsonCache cache = new PonyJsonCache(context, ORIGIN)) {
            save(cache, "", ARTISTS, FIRST);
            try (SQLiteDatabase database = SQLiteDatabase.openOrCreateDatabase(databaseFile(), null)) {
                database.execSQL("CREATE TRIGGER failWrite AFTER INSERT ON responses BEGIN SELECT RAISE(ABORT, 'write failed'); END");
            }
            try (PonyJsonCache.Request older = cache.request("", ARTISTS)) {
                save(cache, "", ARTISTS, SECOND);
                assertArrayEquals(SECOND, read(cache, "", ARTISTS));
                assertArrayEquals(SECOND, older.read());
            }
            assertArrayEquals(FIRST, read(cache, "", ARTISTS));
        }
    }
}
