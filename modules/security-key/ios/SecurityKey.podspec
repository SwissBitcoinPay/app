Pod::Spec.new do |s|
  s.name           = 'SecurityKey'
  s.version        = '1.0.0'
  s.summary        = 'Passkeys of the system and of a security key, with their PRF'
  s.description    = "One system sheet offering the device's passkeys and a FIDO2 security key, with PRF (iOS 26.4 and later for a security key)"
  s.author         = 'sattle.me'
  s.homepage       = 'https://github.com/sattleme/app'
  s.platforms      = {
    :ios => '18.0'
  }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AuthenticationServices'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES'
  }
end
