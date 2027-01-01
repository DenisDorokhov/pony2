package net.dorokhov.pony2;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(PonyActivityPlugin.class);
        registerPlugin(PonyConnectivityPlugin.class);
        registerPlugin(PonyPlaybackPlugin.class);
        registerPlugin(PonyApiPlugin.class);
        super.onCreate(savedInstanceState);
        ImageCacheCleanupWorker.schedule(this);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);

        Bridge bridge = getBridge();
        if (bridge != null) {
            WebView webView = bridge.getWebView();
            webView.setBackgroundColor(getColor(R.color.startup_background));
            getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    if (webView.copyBackForwardList().getCurrentIndex() > 0) {
                        webView.evaluateJavascript("window.history.back()", null);
                        return;
                    }
                    setEnabled(false);
                    try {
                        getOnBackPressedDispatcher().onBackPressed();
                    } finally {
                        setEnabled(true);
                    }
                }
            });
        }
    }
}
