package net.dorokhov.pony2;

import android.content.Context;
import android.content.SharedPreferences;
import okhttp3.HttpUrl;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import java.io.File;
import java.util.Map;

import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 36)
public class PonySessionStoreTest {

    private static final PonySessionStore.Credentials ALICE = new PonySessionStore.Credentials(
            HttpUrl.get("https://pony.example.org/"), "alice", "first-token");
    private final Context context = RuntimeEnvironment.getApplication();
    private final SharedPreferences preferences = context.getSharedPreferences("pony-session", Context.MODE_PRIVATE);
    private final PonySessionStore store = new PonySessionStore(context);

    @Test
    public void restoresOnlyTheActiveCredentialsAfterReopening() {
        assertNull(store.load());
        assertTrue(store.save(ALICE));
        assertEquals(ALICE, new PonySessionStore(context).load());
        assertEquals(Map.of("origin", "https://pony.example.org/", "userId", "alice", "accessToken", "first-token"),
                preferences.getAll());
    }

    @Test
    public void replacesTheEntireSessionAndClearsItAcrossReopens() {
        assertTrue(store.save(ALICE));
        PonySessionStore.Credentials bob = new PonySessionStore.Credentials(
                HttpUrl.get("http://10.0.2.2:8080/"), "bob", "second-token");
        assertTrue(store.save(bob));
        assertEquals(bob, new PonySessionStore(context).load());
        File file = new File(context.getApplicationInfo().dataDir, "shared_prefs/pony-session.xml");
        assertTrue(file.isFile());
        assertTrue(store.delete());
        assertFalse(file.exists());
        assertNull(new PonySessionStore(context).load());
        assertTrue(store.delete());
        assertTrue(store.save(ALICE));
        assertEquals(ALICE, new PonySessionStore(context).load());
    }

    @Test
    public void rejectsIncompleteOrCorruptedCredentials() {
        for (String key : new String[]{"origin", "userId", "accessToken"}) {
            assertTrue(store.save(ALICE));
            assertTrue(preferences.edit().remove(key).commit());
            assertNull(store.load());
            assertTrue(preferences.edit().putString(key, "  ").commit());
            assertNull(store.load());
            assertTrue(preferences.edit().putInt(key, 1).commit());
            assertNull(store.load());
        }
    }

    @Test
    public void acceptsOnlyHttpServerOrigins() {
        assertEquals(ALICE.origin(), PonySessionStore.parseOrigin("https://PONY.example.org:443"));
        assertEquals(HttpUrl.get("http://[::1]:8080/"), PonySessionStore.parseOrigin("http://[::1]:8080"));
        assertTrue(store.save(ALICE));
        for (String value : new String[]{"ftp://pony", "https://", "https://pony:99999", "https://user:pass@pony",
                "https://pony/api", "https://pony/api/..", "https://pony/?query", "https://pony/#fragment"}) {
            assertTrue(preferences.edit().putString("origin", value).commit());
            assertNull(value, store.load());
        }
    }
}
