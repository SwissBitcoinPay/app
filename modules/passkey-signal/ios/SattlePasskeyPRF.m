#import "SattlePasskeyPRF.h"

API_AVAILABLE(ios(18.0))
@implementation SattlePasskeyPRF

+ (void)requestPRFOnRequest:(ASAuthorizationPlatformPublicKeyCredentialRegistrationRequest *)request
                      salt1:(NSData *)salt1
                      salt2:(NSData *_Nullable)salt2 {
  ASAuthorizationPublicKeyCredentialPRFAssertionInputValues *values =
      [[ASAuthorizationPublicKeyCredentialPRFAssertionInputValues alloc] initWithSaltInput1:salt1
                                                                                 saltInput2:salt2];
  request.prf =
      [[ASAuthorizationPublicKeyCredentialPRFRegistrationInput alloc] initWithInputValues:values];
}

+ (BOOL)isSupportedByRegistration:
    (ASAuthorizationPlatformPublicKeyCredentialRegistration *)registration {
  ASAuthorizationPublicKeyCredentialPRFRegistrationOutput *output = registration.prf;
  // No output at all: a password manager that ignored the extension.
  return output != nil && [output isSupported];
}

+ (NSData *_Nullable)firstOutputOfRegistration:
    (ASAuthorizationPlatformPublicKeyCredentialRegistration *)registration {
  return registration.prf.first;
}

+ (NSData *_Nullable)secondOutputOfRegistration:
    (ASAuthorizationPlatformPublicKeyCredentialRegistration *)registration {
  return registration.prf.second;
}

@end
