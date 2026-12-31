package net.dorokhov.pony2;

import android.app.UiModeManager;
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
        boolean dark = "dark".equals(call.getString("theme"));
        int nightMode = call.getBoolean("followSystem", false) ? UiModeManager.MODE_NIGHT_AUTO :
                dark ? UiModeManager.MODE_NIGHT_YES : UiModeManager.MODE_NIGHT_NO;
        getActivity().runOnUiThread(() -> {
            getActivity().getSystemService(UiModeManager.class).setApplicationNightMode(nightMode);
            getActivity().getTheme().applyStyle(dark ? R.style.PonyWindowDark : R.style.PonyWindowLight, true);
            call.resolve();
        });
    }

    @PluginMethod
    public void clearNavigationHistory(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            getBridge().getWebView().clearHistory();
            call.resolve();
        });
    }
}
