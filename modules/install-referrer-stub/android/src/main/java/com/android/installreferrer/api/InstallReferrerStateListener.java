package com.android.installreferrer.api;

/** How a connection of InstallReferrerClient ends, as expo-application listens to it. */
public interface InstallReferrerStateListener {
  void onInstallReferrerSetupFinished(int responseCode);

  void onInstallReferrerServiceDisconnected();
}
