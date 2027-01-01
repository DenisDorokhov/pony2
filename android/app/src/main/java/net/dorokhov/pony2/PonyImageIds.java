package net.dorokhov.pony2;

import android.util.JsonReader;
import android.util.JsonToken;
import androidx.annotation.Nullable;

import java.io.IOException;
import java.io.Reader;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * A complete library snapshot. Only an explicit empty array confirms that all
 * images of a kind disappeared. A missing or malformed array invalidates both.
 */
record PonyImageIds(Set<String> artworkIds, Set<String> externalImageIds) {

    private static final Pattern ID = Pattern.compile("[a-zA-Z0-9_-]+");

    static PonyImageIds read(Reader source) throws IOException {
        Set<String> artwork = null;
        Set<String> external = null;
        try (JsonReader reader = new JsonReader(source)) {
            reader.beginObject();
            while (reader.hasNext()) {
                switch (reader.nextName()) {
                    case "artworkIds" -> artwork = readIds(reader, artwork);
                    case "externalImageIds" -> external = readIds(reader, external);
                    default -> reader.skipValue();
                }
            }
            reader.endObject();
            if (artwork == null || external == null || reader.peek() != JsonToken.END_DOCUMENT) {
                throw new IOException("Incomplete library image snapshot.");
            }
            return new PonyImageIds(artwork, external);
        } catch (IllegalStateException exception) {
            throw new IOException("Invalid library image snapshot.", exception);
        }
    }

    private static Set<String> readIds(JsonReader reader, @Nullable Set<String> previous) throws IOException {
        if (previous != null) {
            throw new IOException("Duplicate image ID array.");
        }
        Set<String> ids = new HashSet<>();
        reader.beginArray();
        while (reader.hasNext()) {
            if (reader.peek() != JsonToken.STRING) {
                throw new IOException("Expected an image ID.");
            }
            String id = reader.nextString();
            if (!ID.matcher(id).matches()) {
                throw new IOException("Invalid image ID.");
            }
            ids.add(id);
        }
        reader.endArray();
        return ids;
    }

    boolean isMissing(String path) {
        if (!PonyImageInterceptor.IMAGE.matcher(path).matches()) {
            return false;
        }
        Set<String> ids = path.startsWith("/api/file/externalImage/") ? externalImageIds : artworkIds;
        return !ids.contains(path.substring(path.lastIndexOf('/') + 1));
    }
}
