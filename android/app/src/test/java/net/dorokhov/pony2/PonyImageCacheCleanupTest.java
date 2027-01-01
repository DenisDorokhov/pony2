package net.dorokhov.pony2;

import android.content.Context;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteException;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.ResponseBody;
import okio.Okio;
import org.junit.After;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.util.Set;

import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 36)
public class PonyImageCacheCleanupTest {

    private static final HttpUrl ORIGIN = HttpUrl.get("https://pony.example.org/");
    private static final MediaType PNG = MediaType.get("image/png");
    private static final String SMALL = "/api/file/artwork/small/one";
    private static final String LARGE = "/api/file/artwork/large/one";
    private static final String EXTERNAL = "/api/file/externalImage/one";
    private static final PonyImageIds EMPTY = new PonyImageIds(Set.of(), Set.of());

    private final Context context = RuntimeEnvironment.getApplication();
    private final PonyImageCache cache = new PonyImageCache(context, ORIGIN);
    private final File directory = new PonyCacheDatabase(context, ORIGIN).directory();

    @After
    public void close() {
        cache.close();
    }

    @Test
    public void comparesIdsByTypeAndRemovesBothArtworkSizesOnlyAfterConfirmation() throws IOException {
        String otherArtwork = "/api/file/artwork/small/two";
        String otherExternal = "/api/file/externalImage/two";
        for (String path : Set.of(SMALL, LARGE, EXTERNAL, otherArtwork, otherExternal)) {
            save(path, path);
        }
        PonyImageCache.Snapshot before = cache.snapshot();
        PonyImageCache.Snapshot candidates = before.missingFrom(new PonyImageIds(Set.of("two"), Set.of("one")));
        assertEquals(Set.of(SMALL, LARGE, otherExternal), candidates.images().keySet());
        assertEquals(before.images(), cache.snapshot().images());
        for (String path : before.images().keySet()) {
            assertCached(path, path);
        }

        cache.remove(candidates);
        assertEquals(Set.of(EXTERNAL, otherArtwork), cache.snapshot().images().keySet());
        for (String path : candidates.images().keySet()) {
            assertFalse(new File(directory, before.images().get(path)).exists());
        }
        assertCached(EXTERNAL, EXTERNAL);
        assertCached(otherArtwork, otherArtwork);
    }

    private void save(String path, String data) throws IOException {
        try (ResponseBody saved = cache.save(path, null, ResponseBody.create(data, PNG))) {
            assertNotNull(saved);
        }
    }

    private void assertCached(String path, String expected) throws IOException {
        try (ResponseBody image = cache.read(path)) {
            assertNotNull(image);
            assertEquals(expected, image.string());
        }
    }

    @Test
    public void keepsReplacementsWithoutValidatorsAndImagesAddedDuringTheServerRequest() throws IOException {
        save(LARGE, "old");
        save(EXTERNAL, "gone");
        PonyImageCache.Snapshot before = cache.snapshot();
        save(LARGE, "new");
        save(SMALL, "added");

        cache.remove(before.missingFrom(EMPTY));
        assertEquals(Set.of(LARGE, SMALL), cache.snapshot().images().keySet());
        assertCached(LARGE, "new");
        assertCached(SMALL, "added");
    }

    @Test
    public void removesFilesLeftByAnInterruptedDownloadAndAnInterruptedReplacement() throws IOException {
        save(LARGE, "old");
        File previous = new File(directory, cache.snapshot().images().get(LARGE));
        save(LARGE, "new");
        // Recreate the state after publishing the new file but before unlinking the old one.
        Files.writeString(previous.toPath(), "old");
        File partial = File.createTempFile("image-", ".bin", directory);
        Files.writeString(partial.toPath(), "partial");

        PonyImageCache.Snapshot candidates = cache.snapshot().missingFrom(new PonyImageIds(Set.of("one"), Set.of()));
        assertEquals(Set.of(previous.getName(), partial.getName()), candidates.orphans());
        assertTrue(previous.exists());
        assertTrue(partial.exists());
        cache.remove(candidates);
        assertFalse(previous.exists());
        assertFalse(partial.exists());
        assertCached(LARGE, "new");
    }

    @Test
    public void cleanupSkipsFilesBeingWrittenByWebViewAndPlayer() throws IOException {
        save(EXTERNAL, "gone");
        try (PonyImageCache webView = new PonyImageCache(context, ORIGIN);
             PonyImageCache player = new PonyImageCache(context, ORIGIN)) {
            ResponseBody cover = download(() -> {
                PonyImageCache.Snapshot before = cache.snapshot();
                assertTrue(before.orphans().isEmpty());
                cache.remove(before.missingFrom(EMPTY));
            });
            ResponseBody thumbnail = download(() -> {
                try (ResponseBody saved = player.save(LARGE, null, cover)) {
                    assertNotNull(saved);
                }
            });
            try (ResponseBody saved = webView.save(SMALL, null, thumbnail)) {
                assertNotNull(saved);
            }
        }
        assertEquals(Set.of(SMALL, LARGE), cache.snapshot().images().keySet());
        assertCached(SMALL, "x");
        assertCached(LARGE, "x");
    }

    private interface DownloadAction {
        void run() throws IOException;
    }

    private static ResponseBody download(DownloadAction beforeFirstWrite) {
        InputStream input = new FilterInputStream(new ByteArrayInputStream(new byte[]{'x'})) {
            @Override
            public int read(byte[] buffer, int offset, int length) throws IOException {
                if (available() > 0) {
                    beforeFirstWrite.run();
                }
                return super.read(buffer, offset, length);
            }
        };
        return ResponseBody.create(Okio.buffer(Okio.source(input)), PNG, 1);
    }

    @Test
    public void unreadableIndexPreventsDeletingBothIndexedAndUnindexedFiles() throws IOException {
        save(SMALL, "cover");
        File partial = File.createTempFile("image-", ".bin", directory);
        PonyImageCache.Snapshot before = cache.snapshot();
        PonyImageCache.Snapshot onlyOrphans = before.missingFrom(new PonyImageIds(Set.of("one"), Set.of()));
        assertEquals(Set.of(partial.getName()), onlyOrphans.orphans());
        try (SQLiteDatabase db = SQLiteDatabase.openOrCreateDatabase(new File(directory, "cache.db"), null)) {
            db.execSQL("ALTER TABLE images RENAME TO inaccessible");
            assertThrows(SQLiteException.class, cache::snapshot);
            assertThrows(SQLiteException.class, () -> cache.remove(onlyOrphans));
            assertThrows(SQLiteException.class, () -> cache.remove(before.missingFrom(EMPTY)));
            assertTrue(partial.exists());
            assertTrue(new File(directory, before.images().get(SMALL)).exists());
            db.execSQL("ALTER TABLE inaccessible RENAME TO images");
        }
        assertCached(SMALL, "cover");
    }
}
