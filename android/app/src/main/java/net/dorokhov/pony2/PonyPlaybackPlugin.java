package net.dorokhov.pony2;

import android.content.ComponentName;
import android.content.Intent;
import android.util.Log;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.core.content.ContextCompat;
import androidx.lifecycle.Lifecycle;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.ListenableFuture;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.function.Consumer;

/**
 * Binds the WebView to Media3 for the lifetime of the activity. Large queues and private
 * session data stay in this process, outside the system media session's Binder messages.
 */
@CapacitorPlugin(name = "PonyPlayback")
@OptIn(markerClass = UnstableApi.class)
public class PonyPlaybackPlugin extends Plugin {

    private final Consumer<JSObject> listener = state -> notifyListeners("playbackState", state);
    private PonyConnectivityPlugin connectivity;
    private @Nullable ListenableFuture<MediaController> connection;
    private @Nullable PonyPlaybackService attachedService;
    private @Nullable PonySessionStore.Credentials configured;
    private @Nullable PonySessionStore.Credentials credentials;
    private boolean destroyed;
    private @Nullable PonyPlaybackService.QueueTransfer transfer;

    @Override
    public void load() {
        connectivity = (PonyConnectivityPlugin) getBridge().getPlugin("PonyConnectivity").getInstance();
        openPlayback(getActivity().getIntent());
    }

    private void openPlayback(@Nullable Intent intent) {
        if (intent != null && PonyPlaybackService.OPEN_PLAYBACK.equals(intent.getAction())) {
            intent.setAction(Intent.ACTION_MAIN);
            notifyListeners("openPlayback", new JSObject(), true);
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        openPlayback(intent);
    }

    CompletableFuture<Void> configureSession(PonySessionStore.Credentials next) {
        transfer = null;
        CompletableFuture<Void> ready = new CompletableFuture<>();
        getActivity().runOnUiThread(() -> {
            if (credentials != null &&
                    (!credentials.origin().equals(next.origin()) || !credentials.userId().equals(next.userId()))) {
                detach();
            }
            credentials = next;
            withService(message -> {
                // A failed player connection must not prevent sign-in. Attach can retry it.
                Log.w("PonyPlayback", message);
                ready.complete(null);
            }, service -> ready.complete(null));
        });
        return ready;
    }

    private void withService(Consumer<String> reject, Consumer<PonyPlaybackService> action) {
        PonySessionStore.Credentials owner = credentials;
        if (destroyed || owner == null) {
            reject.accept("Sign in to use Android playback.");
            return;
        }
        if (connection == null) {
            SessionToken token = new SessionToken(getContext(),
                    new ComponentName(getContext(), PonyPlaybackService.class));
            connection = new MediaController.Builder(getContext(), token)
                    .setListener(new MediaController.Listener() {
                        @Override
                        public void onDisconnected(MediaController controller) {
                            releaseConnection();
                        }
                    })
                    .buildAsync();
        }
        ListenableFuture<MediaController> pending = connection;
        pending.addListener(() -> {
            if (destroyed || pending != connection || credentials != owner) {
                reject.accept("The playback session has changed.");
                return;
            }
            try {
                pending.get();
                PonyPlaybackService service = PonyPlaybackService.connected();
                if (service == null) {
                    releaseConnection();
                    reject.accept("The playback service has stopped.");
                    return;
                }
                if (configured != owner) {
                    service.configureSession(owner);
                    configured = owner;
                }
                action.accept(service);
            } catch (ExecutionException exception) {
                releaseConnection();
                reject.accept("Could not connect to Android playback.");
            } catch (InterruptedException exception) {
                Thread.currentThread().interrupt();
                reject.accept("The Android playback connection was interrupted.");
            } catch (IllegalArgumentException | IllegalStateException exception) {
                reject.accept("The Android playback service rejected the request.");
            }
        }, ContextCompat.getMainExecutor(getContext()));
    }

    private void releaseConnection() {
        detach();
        configured = null;
        ListenableFuture<MediaController> pending = connection;
        connection = null;
        if (pending != null) {
            MediaController.releaseFuture(pending);
        }
    }

    private void detach() {
        if (attachedService != null) {
            attachedService.detach(listener);
            attachedService = null;
        }
    }

    CompletableFuture<Void> clearSession() {
        transfer = null;
        CompletableFuture<Void> cleared = new CompletableFuture<>();
        getActivity().runOnUiThread(() -> {
            credentials = null;
            PonyPlaybackService service = PonyPlaybackService.connected();
            if (!destroyed && service != null) {
                service.clearSession();
            }
            releaseConnection();
            cleared.complete(null);
        });
        return cleared;
    }

    @PluginMethod
    public void attach(PluginCall call) {
        getActivity().runOnUiThread(() -> withService(call::reject, service -> attach(call, service, call::resolve)));
    }

    private void attach(PluginCall call, PonyPlaybackService service, Runnable ready) {
        attachedService = service;
        service.attach(listener, connectivity::isOffline, success -> {
            if (service != attachedService || destroyed || credentials == null) {
                call.reject("The playback session has changed.");
                return;
            }
            if (!success) {
                detach();
                call.reject("Could not restore the playback queue.");
                return;
            }
            ready.run();
        });
    }

    @PluginMethod
    public void command(PluginCall call) {
        JSONArray commands;
        PonyPlaybackService.QueueTransfer prepared;
        try {
            commands = call.getData().getJSONArray("commands");
            if (commands.length() == 1 && commands.getJSONObject(0).has("transfer")) {
                prepared = appendChunk(commands.getJSONObject(0));
                if (prepared == null) {
                    call.resolve();
                    return;
                }
            } else {
                prepared = null;
            }
        } catch (JSONException | IllegalArgumentException exception) {
            transfer = null;
            call.reject("Invalid playback command.");
            return;
        }
        getActivity().runOnUiThread(() -> withService(call::reject, service -> {
            if (service == attachedService) {
                execute(call, service, commands, prepared);
            } else {
                attach(call, service, () -> execute(call, service, commands, prepared));
            }
        }));
    }

    /**
     * Assemble on Capacitor's serial plugin thread. The player sees only the complete replacement.
     */
    private @Nullable PonyPlaybackService.QueueTransfer appendChunk(JSONObject command) throws JSONException {
        JSONObject chunk = command.getJSONObject("transfer");
        JSONArray songs = command.getJSONArray("songs");
        String id = chunk.getString("id");
        int offset = chunk.getInt("offset");
        int total = chunk.getInt("total");
        if (offset == 0) {
            transfer = new PonyPlaybackService.QueueTransfer(id, total, new ArrayList<>(), listener);
        }
        if (!"switchQueue".equals(command.getString("action")) || transfer == null ||
                !transfer.id().equals(id) || transfer.total() != total || transfer.songs().size() != offset ||
                songs.length() == 0 || songs.length() > total - offset) {
            throw new IllegalArgumentException("Invalid queue chunk");
        }
        transfer.songs().addAll(PlaybackSong.parse(songs));
        if (transfer.songs().size() < total) {
            return null;
        }
        PonyPlaybackService.QueueTransfer complete = transfer;
        transfer = null;
        return complete;
    }

    private void execute(PluginCall call, PonyPlaybackService service, JSONArray commands,
                         @Nullable PonyPlaybackService.QueueTransfer prepared) {
        if (!getActivity().getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.STARTED)) {
            call.reject("Open Pony before controlling playback.");
            return;
        }
        try {
            service.command(commands, prepared);
            call.resolve();
        } catch (JSONException | IllegalArgumentException | IllegalStateException exception) {
            call.reject("The Android playback service rejected the command.");
        }
    }

    @Override
    protected void handleOnDestroy() {
        destroyed = true;
        credentials = null;
        releaseConnection();
    }
}
