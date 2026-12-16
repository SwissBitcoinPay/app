#import <AuthenticationServices/AuthenticationServices.h>
#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/**
 * The PRF extension of a passkey's registration (iOS 18): its types are NS_REFINED_FOR_SWIFT,
 * their initializers out of Swift's reach, so PasskeySignalModule.swift sets and reads them here.
 * Not the Breez SDK's PasskeyPRFHelper, another class of the same app: two Objective-C classes of
 * one name cannot be linked together.
 */
API_AVAILABLE(ios(18.0))
@interface SattlePasskeyPRF : NSObject

/** Asks the registration of `request` to evaluate PRF for `salt1` (and `salt2`, when given). */
+ (void)requestPRFOnRequest:(ASAuthorizationPlatformPublicKeyCredentialRegistrationRequest *)request
                      salt1:(NSData *)salt1
                      salt2:(NSData *_Nullable)salt2
    NS_SWIFT_NAME(requestPRF(on:salt1:salt2:));

/** Whether the password manager that made `registration` recognized the PRF extension. */
+ (BOOL)isSupportedByRegistration:(ASAuthorizationPlatformPublicKeyCredentialRegistration *)registration
    NS_SWIFT_NAME(isSupported(by:));

/** The output evaluated for the first salt; nil when none was. */
+ (NSData *_Nullable)firstOutputOfRegistration:
    (ASAuthorizationPlatformPublicKeyCredentialRegistration *)registration
    NS_SWIFT_NAME(firstOutput(of:));

/** The output evaluated for the second salt; nil when none was. */
+ (NSData *_Nullable)secondOutputOfRegistration:
    (ASAuthorizationPlatformPublicKeyCredentialRegistration *)registration
    NS_SWIFT_NAME(secondOutput(of:));

@end

NS_ASSUME_NONNULL_END
