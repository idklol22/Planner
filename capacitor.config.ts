/// <reference types="@capacitor/background-runner" />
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
  plugins: {
    // Partner-activity check while the app is closed. iOS runs it when the
    // system allows (not on a schedule); Android at best every 15 minutes.
    BackgroundRunner: {
      label: "dev.planner.app.check",
      src: "runners/background.js",
      event: "check",
      repeat: true,
      interval: 30,
      autoStart: true,
    },
  },
};

export default config;
