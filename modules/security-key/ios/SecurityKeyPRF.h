#import <AuthenticationServices/AuthenticationServices.h>

NS_ASSUME_NONNULL_BEGIN

/**
 * PRF inputs and outputs of passkey requests and credentials, platform or security key. The PRF
 * types have no Swift initializers (NS_REFINED_FOR_SWIFT). A security key's `prf` only exists from
 * iOS 26.4 on: it is reached by key-value coding, after checking that the object answers it, so
 * that this compiles whatever SDK builds it.
 */
API_AVAILABLE(ios(18.0))
@interface SecurityKeyPRF : NSObject

/** Whether `object` (a request or a credential) has a `prf` property. */
+ (BOOL)hasPRF:(id)object NS_SWIFT_NAME(hasPRF(_:));

/** Sets `prf.eval` of an assertion request; NO when the request has no `prf`. */
+ (BOOL)setAssertionPRFOn:(id)request
                    salt1:(NSData *)salt1
                    salt2:(NSData *_Nullable)salt2
    NS_SWIFT_NAME(setAssertionPRF(on:salt1:salt2:));

/** Sets `prf.eval` of a registration request; NO when the request has no `prf`. */
+ (BOOL)setRegistrationPRFOn:(id)request
                       salt1:(NSData *)salt1
                       salt2:(NSData *_Nullable)salt2
    NS_SWIFT_NAME(setRegistrationPRF(on:salt1:salt2:));

/** The PRF outputs of a credential (registration or assertion), first then second; empty if none. */
+ (NSArray<NSData *> *)outputsOf:(id)credential NS_SWIFT_NAME(outputs(of:));

@end

NS_ASSUME_NONNULL_END
