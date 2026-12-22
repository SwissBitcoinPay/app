import { useEffect, useState } from "react";

import { getReceiveSparkAddress } from "@/lib/breez/wallet";
import { logFailure } from "@/lib/log/log";

type SparkRead = { address: string | null; failed: boolean };

const READING: SparkRead = { address: null, failed: false };

/**
 * "Receive"'s Spark address, the wallet `walletId`'s: read from the wallet each time it shows, as
 * it is always the same, and nothing of it is kept on the device. `address` null: being read, or
 * not read (`failed`); `retry` reads it again.
 */
export function useReceiveSpark(walletId: string): SparkRead & { retry: () => void } {
  const [read, setRead] = useState(READING);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    // Left meanwhile (another tab, the panel closed with the wallet): nothing to show nor to log.
    let shown = true;
    getReceiveSparkAddress(walletId).then(
      (address) => {
        if (shown) setRead({ address, failed: false });
      },
      (error: unknown) => {
        if (!shown) return;
        logFailure("Reading the wallet's Spark address failed", error);
        setRead({ address: null, failed: true });
      }
    );
    return () => {
      shown = false;
    };
  }, [walletId, attempt]);
  return {
    ...read,
    retry: () => {
      setRead(READING);
      setAttempt((count) => count + 1);
    }
  };
}
