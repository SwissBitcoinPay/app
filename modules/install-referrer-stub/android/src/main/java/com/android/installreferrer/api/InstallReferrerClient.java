package com.android.installreferrer.api;

import android.content.Context;
import android.os.RemoteException;

/**
 * Google Play's Install Referrer client, as expo-application calls it, without Google Play: the
 * app never asks where it was installed from (plugins/google-stubs). Every connection finishes with
 * FEATURE_NOT_SUPPORTED, as on a device without the Play Store: expo-application's
 * getInstallReferrerAsync then rejects.
 */
public final class InstallReferrerClient {
  /** The connection's results, under the names expo-application reads. */
  public static final class InstallReferrerResponse {
    public static final int SERVICE_DISCONNECTED = -1;
    public static final int OK = 0;
    public static final int SERVICE_UNAVAILABLE = 1;
    public static final int FEATURE_NOT_SUPPORTED = 2;
    public static final int DEVELOPER_ERROR = 3;
    public static final int PERMISSION_ERROR = 4;

    private InstallReferrerResponse() {}
  }

  /** Builds the client; the context is not used. */
  public static final class Builder {
    private Builder() {}

    public InstallReferrerClient build() {
      return new InstallReferrerClient();
    }
  }

  public static Builder newBuilder(Context context) {
    return new Builder();
  }

  private InstallReferrerClient() {}

  /** Never ready: there is no service to connect to. */
  public boolean isReady() {
    return false;
  }

  /** Finishes at once, unsupported. */
  public void startConnection(InstallReferrerStateListener listener) {
    listener.onInstallReferrerSetupFinished(InstallReferrerResponse.FEATURE_NOT_SUPPORTED);
  }

  public void endConnection() {}

  /** There is no referrer to read: never connected. */
  public ReferrerDetails getInstallReferrer() throws RemoteException {
    throw new RemoteException("The install referrer is not available.");
  }
}
