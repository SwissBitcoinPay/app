Pod::Spec.new do |s|
  s.name           = 'PasskeySignal'
  s.version        = '1.0.0'
  s.summary        = "Creates the app's passkey and keeps the device's password managers up to date"
  s.description    = "AuthenticationServices: creates a passkey with PRF and reads whether its password manager recognized it, and reports a passkey's new name, or an unusable passkey, to the password managers enabled on the device (Signal API)"
  s.author         = 'sattle.me'
  s.homepage       = 'https://github.com/sattleme/app'
  s.platforms      = {
    :ios => '18.0'
  }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES'
  }
end
