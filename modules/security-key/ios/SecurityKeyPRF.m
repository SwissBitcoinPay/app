#import "SecurityKeyPRF.h"

@implementation SecurityKeyPRF

+ (BOOL)hasPRF:(id)object {
  return [object respondsToSelector:NSSelectorFromString(@"prf")];
}

+ (BOOL)setAssertionPRFOn:(id)request salt1:(NSData *)salt1 salt2:(NSData *)salt2 {
  if (![request respondsToSelector:NSSelectorFromString(@"setPrf:")]) return NO;
  ASAuthorizationPublicKeyCredentialPRFAssertionInputValues *values =
      [[ASAuthorizationPublicKeyCredentialPRFAssertionInputValues alloc] initWithSaltInput1:salt1
                                                                                saltInput2:salt2];
  ASAuthorizationPublicKeyCredentialPRFAssertionInput *input =
      [[ASAuthorizationPublicKeyCredentialPRFAssertionInput alloc] initWithInputValues:values
                                                               perCredentialInputValues:nil];
  [request setValue:input forKey:@"prf"];
  return YES;
}

+ (BOOL)setRegistrationPRFOn:(id)request salt1:(NSData *)salt1 salt2:(NSData *)salt2 {
  if (![request respondsToSelector:NSSelectorFromString(@"setPrf:")]) return NO;
  ASAuthorizationPublicKeyCredentialPRFAssertionInputValues *values =
      [[ASAuthorizationPublicKeyCredentialPRFAssertionInputValues alloc] initWithSaltInput1:salt1
                                                                                saltInput2:salt2];
  ASAuthorizationPublicKeyCredentialPRFRegistrationInput *input =
      [[ASAuthorizationPublicKeyCredentialPRFRegistrationInput alloc] initWithInputValues:values];
  [request setValue:input forKey:@"prf"];
  return YES;
}

+ (NSArray<NSData *> *)outputsOf:(id)credential {
  if (![self hasPRF:credential]) return @[];
  id output = [credential valueForKey:@"prf"];
  NSMutableArray<NSData *> *outputs = [NSMutableArray array];
  if ([output isKindOfClass:[ASAuthorizationPublicKeyCredentialPRFAssertionOutput class]]) {
    ASAuthorizationPublicKeyCredentialPRFAssertionOutput *assertion = output;
    if (assertion.first) [outputs addObject:assertion.first];
    if (assertion.first && assertion.second) [outputs addObject:assertion.second];
  } else if ([output isKindOfClass:[ASAuthorizationPublicKeyCredentialPRFRegistrationOutput class]]) {
    ASAuthorizationPublicKeyCredentialPRFRegistrationOutput *registration = output;
    if (registration.first) [outputs addObject:registration.first];
    if (registration.first && registration.second) [outputs addObject:registration.second];
  }
  return outputs;
}

@end
