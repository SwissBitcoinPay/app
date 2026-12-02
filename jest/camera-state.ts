/**
 * The camera both fakes share: expo-camera's (the web app's, jest/expo-camera.tsx) and VisionCamera's
 * (the apps', jest/vision-camera.tsx). Tests drive it through either module: `scan` shows a code to
 * the camera on screen, `permission` and `device` say what the system allows and has.
 */

/** The camera on screen: hands a code shown to it to its reader. */
let reader: ((data: string) => void) | null = null;

export const permission = { granted: true, canAskAgain: true, status: "granted" };

/**
 * The device has no camera, or it cannot start: each camera mounted reports a mount error.
 * `listed`: whether a browser lists a camera (CameraView.isAvailableAsync, the web app's).
 */
export const device = { cameraFails: false, listed: true };

export function resetCamera(): void {
  reader = null;
  runningError = null;
  device.cameraFails = false;
  device.listed = true;
  permission.granted = true;
  permission.canAskAgain = true;
  permission.status = "granted";
}

/** The running camera's error handler, set by the camera that started (jest/vision-camera.tsx). */
let runningError: ((error: Error) => void) | null = null;

/** The camera that started takes the running camera's errors; it gives them back as it unmounts. */
export function takeRunningError(own: (error: Error) => void): () => void {
  runningError = own;
  return () => {
    if (runningError === own) runningError = null;
  };
}

/** An error of the running camera (VisionCamera's session), after it started. */
export function failRunning(): void {
  if (!runningError) throw new Error("No camera is running");
  runningError(new Error("Camera session error"));
}

/** A code shown to the camera. */
export function scan(data: string): void {
  if (!reader) throw new Error("No camera is scanning");
  reader(data);
}

/** The camera that mounts takes over the reader; it gives it back as it unmounts. */
export function takeReader(own: (data: string) => void): () => void {
  reader = own;
  return () => {
    if (reader === own) reader = null;
  };
}

/** The permission as the system grants it once asked. */
export function grant(): void {
  permission.granted = true;
  permission.status = "granted";
}
