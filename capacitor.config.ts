import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "dev.planner.app",
  appName: "Planner",
  webDir: "dist",
  android: {
    // Keep the WebView behind the status bar in sync with the dark app theme,
    // and let Capacitor reserve system-bar insets on Android 15+.
    backgroundColor: "#0b0b0a",
    adjustMarginsForEdgeToEdge: "force",
  },
  ios: {
    contentInset: "never",
    backgroundColor: "#000000",
  },
};

export default config;
