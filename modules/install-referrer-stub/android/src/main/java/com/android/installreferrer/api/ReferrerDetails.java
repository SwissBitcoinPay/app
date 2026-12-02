package com.android.installreferrer.api;

/** A referrer, which InstallReferrerClient never has: no instance is ever made. */
public final class ReferrerDetails {
  private ReferrerDetails() {}

  public String getInstallReferrer() {
    return null;
  }
}
