import { StyleSheet } from "react-native";
import { WebView } from "react-native-webview";

import { logFailure } from "@/lib/log/log";

/** The page itself: what its HTML source loads as (iOS asks for it, Android does not). */
const PAGE_URL = "about:blank";

/** Every URL reaches `onShouldStartLoadWithRequest`, which lets none but the page's own load. */
const ALL_ORIGINS = ["*"];

/** The preview could not be drawn: printing makes its own document, and stays possible. */
function failed(reason: string): void {
  logFailure("Drawing the poster's preview failed", { name: reason });
}

/**
 * The poster as it prints, drawn from its own document (poster-html.ts, `preview`) by the system's
 * web engine, filling its parent: an image only, without script, navigation, storage nor file
 * access. The web: PosterPreview.web.tsx.
 */
export function PosterPreview({ html }: { html: string }) {
  return (
    <WebView
      source={{ html }}
      originWhitelist={ALL_ORIGINS}
      onShouldStartLoadWithRequest={({ url }) => url === PAGE_URL}
      onError={() => failed("load")}
      onRenderProcessGone={() => failed("process")}
      onContentProcessDidTerminate={() => failed("process")}
      javaScriptEnabled={false}
      setSupportMultipleWindows={false}
      domStorageEnabled={false}
      cacheEnabled={false}
      incognito
      thirdPartyCookiesEnabled={false}
      sharedCookiesEnabled={false}
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      allowsLinkPreview={false}
      geolocationEnabled={false}
      mixedContentMode="never"
      scrollEnabled={false}
      overScrollMode="never"
      showsVerticalScrollIndicator={false}
      showsHorizontalScrollIndicator={false}
      // The sheet's own sizes, whatever the system's text size: Android would enlarge its texts,
      // and raise those under 8 px.
      textZoom={100}
      minimumFontSize={1}
      style={styles.view}
      testID="poster-preview"
    />
  );
}

const styles = StyleSheet.create({
  view: { flex: 1, backgroundColor: "transparent", pointerEvents: "none" }
});
