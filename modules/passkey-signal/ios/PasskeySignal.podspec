Pod::Spec.new do |s|
  s.name           = 'PasskeySignal'
  s.version        = '1.0.0'
  s.summary        = "Renames the app's passkey in the device's password managers"
  s.description    = "The Signal API of AuthenticationServices: reports a passkey's new name to the password managers enabled on the device"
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
