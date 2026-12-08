// Devices, live from the server (plan step 6.2), and which one this browser is.

import { useQuery } from "@tanstack/react-query";
import { applyListDelta, type Device, type ListDelta } from "@loom/contract";
import { liveQueryOptions, streamOf } from "../live/live-query.ts";
import { client, orpc } from "../rpc/client.ts";

export const devicesQuery = liveQueryOptions<Device[], ListDelta<Device>>({
  queryKey: ["device", "list"],
  open: (resumeFrom, signal) =>
    streamOf(client.device.list(undefined, { lastEventId: resumeFrom, signal })),
  apply: applyListDelta,
});

/** Every Device, oldest sign-in first, or undefined until the first snapshot. */
export function useDevices(): Device[] | undefined {
  return useQuery(devicesQuery).data;
}

/** This browser's Device id; null in the desktop window. Undefined while loading. */
export function useSelfDeviceId(): string | null | undefined {
  return useQuery({ ...orpc.device.self.queryOptions(), staleTime: Infinity }).data?.deviceId;
}
