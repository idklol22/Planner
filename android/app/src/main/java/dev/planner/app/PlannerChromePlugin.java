package dev.planner.app;

import android.graphics.Color;
import android.view.View;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "PlannerChrome")
public class PlannerChromePlugin extends Plugin {
    @PluginMethod
    public void apply(PluginCall call) {
        String hex = call.getString("color", "");
        if (!hex.matches("#[0-9a-fA-F]{6}")) {
            call.reject("Expected a six-digit frame colour");
            return;
        }
        int color = Color.parseColor(hex);
        boolean light = !call.getBoolean("dark", true);
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            View webView = getBridge().getWebView();
            // On edge-to-edge devices Capacitor reserves the insets as WebView margins.
            if (webView.getParent() instanceof View) {
                ((View) webView.getParent()).setBackgroundColor(color);
            }
            webView.setBackgroundColor(color);
            window.setStatusBarColor(color);
            window.setNavigationBarColor(color);
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
            bars.setAppearanceLightStatusBars(light);
            bars.setAppearanceLightNavigationBars(light);
            call.resolve();
        });
    }
}
