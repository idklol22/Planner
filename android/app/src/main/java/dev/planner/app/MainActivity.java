package dev.planner.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Must run before super.onCreate: the bridge exports plugin headers to JS
        // while it is built. Registered later, JS silently uses the web no-op.
        registerPlugin(PlannerWidgetPlugin.class);
        registerPlugin(PlannerChromePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
