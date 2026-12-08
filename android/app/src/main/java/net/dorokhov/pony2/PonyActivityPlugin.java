package net.dorokhov.pony2;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Applies the window theme and manages navigation history for the app's WebView.
 */
@CapacitorPlugin(name = "PonyActivity")
public class PonyActivityPlugin extends Plugin {

    @PluginMethod
    public void setTheme(PluginCall call) {
        int style = "dark".equals(call.getString("theme")) ? R.style.PonyWindowDark : R.style.PonyWindowLight;
        getActivity().runOnUiThread(() -> {
            getActivity().getTheme().applyStyle(style, true);
            call.resolve();
        });
    }

    @PluginMethod
    public void clearHistory(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            getBridge().getWebView().clearHistory();
            call.resolve();
        });
    }
}
