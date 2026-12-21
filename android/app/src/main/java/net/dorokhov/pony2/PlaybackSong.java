package net.dorokhov.pony2;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Keeps the complete SongDetailsDto for the mobile UI and gives each insertion its own identity.
 */
record PlaybackSong(String occurrenceId, JSONObject details) {

    static List<PlaybackSong> parse(JSONArray songs) throws JSONException {
        List<PlaybackSong> result = new ArrayList<>(songs.length());
        for (int i = 0; i < songs.length(); i++) {
            JSONObject details = songs.getJSONObject(i);
            details.getJSONObject("song").getString("id");
            details.getJSONObject("albumDetails").getJSONObject("album");
            details.getJSONObject("albumDetails").getJSONObject("artist").getString("id");
            result.add(new PlaybackSong(UUID.randomUUID().toString(), details));
        }
        return result;
    }

    PlaybackSong newOccurrence() {
        return new PlaybackSong(UUID.randomUUID().toString(), details);
    }

    JSONObject song() {
        return details.optJSONObject("song");
    }

    String id() {
        return song().optString("id");
    }

    JSONObject album() {
        return details.optJSONObject("albumDetails").optJSONObject("album");
    }

    JSONObject artist() {
        return details.optJSONObject("albumDetails").optJSONObject("artist");
    }
}
