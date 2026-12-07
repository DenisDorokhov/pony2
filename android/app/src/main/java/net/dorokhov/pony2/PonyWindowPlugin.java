package net.dorokhov.pony2;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Supplies the window background that Capacitor draws behind the system bars.
 */
@CapacitorPlugin(name = "PonyWindow")
public class PonyWindowPlugin extends Plugin {

    @PluginMethod
    public void setTheme(PluginCall call) {
        int style = "dark".equals(call.getString("theme")) ? R.style.PonyWindowDark : R.style.PonyWindowLight;
        getActivity().runOnUiThread(() -> {
            getActivity().getTheme().applyStyle(style, true);
            call.resolve();
        });
    }
}
