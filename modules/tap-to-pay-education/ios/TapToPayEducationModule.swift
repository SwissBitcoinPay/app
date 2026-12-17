import ExpoModulesCore
import UIKit

#if canImport(ProximityReader)
  import ProximityReader
#endif

/**
 Apple's merchant education for Tap to Pay on iPhone (src/lib/tap-to-pay/education.ts): how to take
 a contactless payment with the iPhone, in Apple's own screens (ProximityReaderDiscovery, iOS 18),
 which Apple keeps current and fits to the merchant's region. Apple asks an app that takes payments
 with Tap to Pay on iPhone to show it once the merchant accepted Tap to Pay's terms, and from its
 settings. Presented over the app's top screen, on the main thread, where UIKit lives.
 */
public class TapToPayEducationModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TapToPayEducation")

    // True once Apple's "how to tap" content was presented; false where the SDK has no
    // ProximityReader. Rejects when Apple gives no content for this device (its model, its region,
    // no network) or the app has no screen to present it from.
    AsyncFunction("showEducation") { () async throws -> Bool in
      try await Self.showHowToTap()
    }
  }

  @MainActor
  private static func showHowToTap() async throws -> Bool {
    #if canImport(ProximityReader)
      let discovery = ProximityReaderDiscovery()
      let content = try await discovery.content(for: .payment(.howToTap))
      // The screen on top once the content is there: Apple may fetch it over the network first.
      guard let presenter = topViewController() else { throw NoScreenException() }
      try await discovery.presentContent(content, from: presenter)
      return true
    #else
      return false
    #endif
  }

  /**
   The screen the person sees: the root of the key window of the scene in front, then the screens
   presented over it, down to the last one that is not being dismissed (UIKit presents only from
   the top of that chain).
   */
  @MainActor
  private static func topViewController() -> UIViewController? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let scene = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
    var top = scene?.keyWindow?.rootViewController
    while let presented = top?.presentedViewController, !presented.isBeingDismissed {
      top = presented
    }
    return top
  }
}

private final class NoScreenException: Exception {
  override var code: String { "ERR_TAP_TO_PAY_EDUCATION_NO_SCREEN" }
  override var reason: String { "No screen to present Apple's Tap to Pay education from" }
}
