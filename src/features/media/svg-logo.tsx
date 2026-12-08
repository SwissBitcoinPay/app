import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";

import { outOfReach } from "@/components/ui/reach";
import { logFailure } from "@/lib/log/log";

import { PickImageError } from "./pick-image";
import {
  readRasterMessage,
  rasterPage,
  svgPlan,
  SVG_RASTER_TIMEOUT_MS,
  type SvgPlan
} from "./svg-raster";

/*
 * An SVG logo made a PNG in the apps (svg-raster.ts): drawn by the system's web engine, in a
 * WebView mounted, hidden, for the time of one drawing, whose page (rasterPage) the app gives
 * itself. It holds the SVG in its script, and posts the PNG back (`onMessage`). It loads nothing:
 * its policy allows no request, it navigates nowhere (the page itself only), opens no window, reads
 * no file, keeps no cache nor cookie. Its failures (no system WebView, a canvas refused, no answer
 * within SVG_RASTER_TIMEOUT_MS) reject with a PickImageError ("unreadable").
 */

type Job = { id: number; plan: SvgPlan; html: string };

type Settle = (result: Uint8Array | Error) => void;

/** The page itself: what its HTML source loads as (iOS asks for it, Android does not). */
const PAGE_URL = "about:blank";

/** Every URL reaches `onShouldStartLoadWithRequest`, which lets none but the page's own load. */
const ALL_ORIGINS = ["*"];

/** A window the page asks for (`target="_blank"`, `window.open`): none opens. */
function openNoWindow(): void {}

let jobs = 0;

/**
 * `rasterize`: the PNG of an SVG logo's text (one at a time: a new one cancels the one before);
 * `host`: the hidden WebView that draws it, to render in the screen that picks a logo (nothing
 * while none is drawn). Leaving the screen cancels a drawing.
 */
export function useSvgRaster(): {
  rasterize: (svg: string) => Promise<Uint8Array>;
  host: ReactNode;
} {
  const [job, setJob] = useState<Job | null>(null);
  const running = useRef<{ id: number; settle: Settle } | null>(null);

  const finish = useCallback((id: number, result: Uint8Array | Error) => {
    const current = running.current;
    if (!current || current.id !== id) return;
    running.current = null;
    setJob(null);
    current.settle(result);
  }, []);

  const fail = useCallback(
    (id: number, reason: string) => {
      if (running.current?.id !== id) return;
      logFailure("Drawing an SVG logo failed", { name: reason });
      finish(id, new PickImageError("unreadable", `The SVG could not be drawn (${reason})`));
    },
    [finish]
  );

  useEffect(
    () => () => {
      const current = running.current;
      running.current = null;
      current?.settle(new PickImageError("unreadable", "The screen was left"));
    },
    []
  );

  const rasterize = useCallback(
    (svg: string) =>
      new Promise<Uint8Array>((resolve, reject) => {
        const plan = svgPlan(svg);
        if (!plan) {
          reject(new PickImageError("unreadable", "Not an SVG of a known size"));
          return;
        }
        const before = running.current;
        if (before) finish(before.id, new PickImageError("unreadable", "Another logo was picked"));
        jobs += 1;
        const id = jobs;
        const timer = setTimeout(() => fail(id, "timeout"), SVG_RASTER_TIMEOUT_MS);
        running.current = {
          id,
          settle: (result) => {
            clearTimeout(timer);
            if (result instanceof Uint8Array) resolve(result);
            else reject(result);
          }
        };
        setJob({ id, plan, html: rasterPage(plan) });
      }),
    [fail, finish]
  );

  const host = job ? (
    <RasterView
      key={job.id}
      job={job}
      onAnswer={(data) => {
        const answer = readRasterMessage(data, job.plan);
        if ("png" in answer) finish(job.id, answer.png);
        else fail(job.id, answer.failure);
      }}
      onFailure={(reason) => fail(job.id, reason)}
    />
  ) : null;
  return { rasterize, host };
}

/** The hidden WebView of one drawing: out of sight, of touch and of screen readers. */
function RasterView({
  job,
  onAnswer,
  onFailure
}: {
  job: Job;
  onAnswer: (data: string) => void;
  onFailure: (reason: string) => void;
}) {
  return (
    <View style={styles.host} {...outOfReach(true)}>
      <WebView
        source={{ html: job.html }}
        originWhitelist={ALL_ORIGINS}
        onShouldStartLoadWithRequest={({ url }) => url === PAGE_URL}
        onOpenWindow={openNoWindow}
        onMessage={({ nativeEvent }) => onAnswer(nativeEvent.data)}
        onError={() => onFailure("load")}
        onHttpError={() => onFailure("http")}
        onRenderProcessGone={() => onFailure("process")}
        onContentProcessDidTerminate={() => onFailure("process")}
        javaScriptEnabled
        javaScriptCanOpenWindowsAutomatically={false}
        setSupportMultipleWindows={false}
        domStorageEnabled={false}
        cacheEnabled={false}
        cacheMode="LOAD_NO_CACHE"
        incognito
        thirdPartyCookiesEnabled={false}
        sharedCookiesEnabled={false}
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        allowsLinkPreview={false}
        geolocationEnabled={false}
        mixedContentMode="never"
        style={styles.view}
        testID="svg-logo-raster"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // A view the size of a pixel, transparent: some engines draw nothing for a view of none.
  host: {
    position: "absolute",
    left: 0,
    top: 0,
    width: 1,
    height: 1,
    opacity: 0,
    pointerEvents: "none"
  },
  view: { width: 1, height: 1, backgroundColor: "transparent" }
});
