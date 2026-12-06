package net.dorokhov.pony2;

import android.content.ComponentName;
import android.content.Intent;
import android.os.Bundle;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.core.content.ContextCompat;
import androidx.media3.common.C;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionCommand;
import androidx.media3.session.SessionResult;
import androidx.media3.session.SessionToken;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.ListenableFuture;

import java.util.concurrent.ExecutionException;
import java.util.function.Consumer;

/**
 * Connects the Angular test player to the service without tying playback to the activity lifecycle.
 */
@CapacitorPlugin(name = "PonyPlayback")
@OptIn(markerClass = UnstableApi.class)
public class NativePlaybackPlugin extends Plugin {

    private @Nullable ListenableFuture<MediaController> connection;
    private boolean destroyed;

    @Override
    public void load() {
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

    @PluginMethod
    public void configure(PluginCall call) {
        Bundle args = new Bundle();
        args.putString("origin", call.getString("origin", ""));
        args.putString("userId", call.getString("userId", ""));
        args.putString("accessToken", call.getString("accessToken", ""));
        sendCommand(call, PonyPlaybackService.CONFIGURE, args);
    }

    private void sendCommand(PluginCall call, SessionCommand command, Bundle args) {
        withController(call, controller -> {
            if (command.equals(PonyPlaybackService.START_QUEUE) && !getActivity().hasWindowFocus()) {
                call.reject("Open Pony before starting playback.");
                return;
            }
            ListenableFuture<SessionResult> result = controller.sendCustomCommand(command, args);
            result.addListener(() -> {
                try {
                    if (result.get().resultCode == SessionResult.RESULT_SUCCESS) {
                        call.resolve();
                    } else {
                        call.reject("The Android playback service rejected the command.");
                    }
                } catch (ExecutionException exception) {
                    call.reject("The Android playback service could not complete the command.");
                } catch (InterruptedException exception) {
                    Thread.currentThread().interrupt();
                    call.reject("The Android playback command was interrupted.");
                }
            }, ContextCompat.getMainExecutor(getContext()));
        });
    }

    private void withController(PluginCall call, Consumer<MediaController> action) {
        getActivity().runOnUiThread(() -> {
            if (destroyed) {
                call.reject("The playback screen has closed.");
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
                if (destroyed || pending != connection) {
                    call.reject("The playback connection was closed.");
                    return;
                }
                try {
                    action.accept(pending.get());
                } catch (ExecutionException exception) {
                    releaseConnection();
                    call.reject("Could not connect to Android playback.");
                } catch (InterruptedException exception) {
                    Thread.currentThread().interrupt();
                    call.reject("The Android playback connection was interrupted.");
                }
            }, ContextCompat.getMainExecutor(getContext()));
        });
    }

    private void releaseConnection() {
        ListenableFuture<MediaController> pending = connection;
        connection = null;
        if (pending != null) {
            MediaController.releaseFuture(pending);
        }
    }

    @PluginMethod
    public void clearSession(PluginCall call) {
        sendCommand(call, PonyPlaybackService.CLEAR_SESSION, Bundle.EMPTY);
    }

    @PluginMethod
    public void startQueue(PluginCall call) {
        JSArray tracks = call.getArray("tracks");
        if (tracks == null) {
            call.reject("A test queue is required.");
            return;
        }
        Bundle args = new Bundle();
        args.putString("tracks", tracks.toString());
        sendCommand(call, PonyPlaybackService.START_QUEUE, args);
    }

    @PluginMethod
    public void stopQueue(PluginCall call) {
        sendCommand(call, PonyPlaybackService.STOP_QUEUE, Bundle.EMPTY);
    }

    @PluginMethod
    public void play(PluginCall call) {
        withController(call, controller -> {
            controller.play();
            call.resolve();
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        withController(call, controller -> {
            controller.pause();
            call.resolve();
        });
    }

    @PluginMethod
    public void seek(PluginCall call) {
        Long positionMs = call.getLong("positionMs");
        if (positionMs == null || positionMs < 0) {
            call.reject("A nonnegative playback position is required.");
            return;
        }
        withController(call, controller -> {
            controller.seekTo(positionMs);
            call.resolve();
        });
    }

    @PluginMethod
    public void getState(PluginCall call) {
        withController(call, controller -> {
            MediaMetadata metadata = controller.getMediaMetadata();
            PlaybackException error = controller.getPlayerError();
            long duration = controller.getDuration();
            JSObject state = new JSObject()
                    .put("count", controller.getMediaItemCount())
                    .put("index", controller.getCurrentMediaItemIndex())
                    .put("title", metadata.title == null ? "" : metadata.title.toString())
                    .put("playing", controller.getPlayWhenReady())
                    .put("loading", controller.getPlaybackState() == Player.STATE_BUFFERING)
                    .put("positionMs", controller.getCurrentPosition())
                    .put("durationMs", duration == C.TIME_UNSET ? 0 : duration);
            if (error != null) {
                state.put("error", error.getErrorCodeName());
            }
            call.resolve(state);
        });
    }

    @Override
    protected void handleOnDestroy() {
        destroyed = true;
        releaseConnection();
    }
}
