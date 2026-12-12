# The Breez Spark SDK's Rust core for Swift, 0.29.0 (the version of the app's React Native package),
# for the notification service extension only (plugins/card-notification-extension). Breez's own
# podspecs in breez/breez-sdk-spark-swift still name 0.11.0-dev2: this one pins the release that
# Package.swift names at the tag 0.29.0, with its checksum.
Pod::Spec.new do |s|
  s.name                  = "SattlemeBreezSdkSparkFFI"
  s.version               = "0.29.0"
  s.summary               = "Breez Spark SDK 0.29.0, Rust core (breez_sdk_sparkFFI.xcframework)"
  s.homepage              = "https://github.com/breez/breez-sdk-spark-swift"
  s.license               = { :type => "MIT" }
  s.authors               = { "Breez" => "contact@breez.technology" }
  s.source                = {
    :http => "https://github.com/breez/breez-sdk-spark-swift/releases/download/0.29.0/breez_sdk_sparkFFI.xcframework.zip",
    :sha256 => "1c148397536f94ae80cf6ef327f6631333745761d0aab12abd5a63b6c6780e89"
  }
  s.ios.deployment_target = "13.0"
  s.vendored_frameworks   = "breez_sdk_sparkFFI.xcframework"
end
