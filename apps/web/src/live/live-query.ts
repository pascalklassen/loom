// Server lists and records kept fresh by pushed deltas. A live query's queryFn
// starts following a live stream and resolves with its first snapshot; every
// later snapshot and delta lands with `setQueryData`. The stream runs as long
// as the query is in the cache, so it stops when Query garbage-collects it, and
// restarts with a fresh snapshot when the query is invalidated.
//
// For hot data, which changes several times a second, use live-store.ts.

import { hashKey, queryOptions, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { followLive, type LiveEvent } from "@loom/contract";

export interface LiveQuerySource<S, D> {
  queryKey: QueryKey;
  /** Opens one subscription, resuming from `resumeFrom` when given. */
  open: (resumeFrom: string | undefined, signal: AbortSignal) => AsyncIterable<LiveEvent<S, D>>;
  /** The value after one delta. Throwing refetches the query, which takes a new snapshot. */
  apply: (value: S, delta: D) => S;
}

interface Follower {
  stop: () => void;
  hasValue: boolean;
  /** The value as of the last event, which the cache must end up holding. */
  latest: unknown;
}

const followersByClient = new WeakMap<QueryClient, Map<string, Follower>>();

function followersOf(client: QueryClient): Map<string, Follower> {
  const existing = followersByClient.get(client);
  if (existing) return existing;
  const followers = new Map<string, Follower>();
  followersByClient.set(client, followers);
  client.getQueryCache().subscribe((event) => {
    const follower = followers.get(event.query.queryHash);
    if (!follower) return;
    if (event.type === "removed") {
      follower.stop();
      followers.delete(event.query.queryHash);
    } else if (
      event.type === "updated" &&
      event.action.type === "success" &&
      !event.action.manual &&
      follower.hasValue &&
      event.query.state.data !== follower.latest
    ) {
      // The queryFn's result landed after deltas that followed its snapshot.
      client.setQueryData(event.query.queryKey, follower.latest);
    }
  });
  return followers;
}

function startFollowing<S, D>(client: QueryClient, source: LiveQuerySource<S, D>): Promise<S> {
  const followers = followersOf(client);
  const hash = hashKey(source.queryKey);
  followers.get(hash)?.stop();

  return new Promise<S>((resolve) => {
    const abort = new AbortController();
    const follower: Follower = { stop: () => abort.abort(), hasValue: false, latest: undefined };
    followers.set(hash, follower);

    const publish = (value: S) => {
      const first = !follower.hasValue;
      follower.latest = value;
      follower.hasValue = true;
      if (first) resolve(value);
      else client.setQueryData(source.queryKey, value);
    };

    void followLive<S, D>(
      source.open,
      {
        snapshot: (value) => publish(value),
        delta: (delta) => {
          if (!follower.hasValue) return;
          let next: S;
          try {
            next = source.apply(follower.latest as S, delta);
          } catch {
            void client.invalidateQueries({ queryKey: source.queryKey, exact: true });
            return;
          }
          publish(next);
        },
      },
      { signal: abort.signal },
    );
  });
}

/** Query options for a live stream: `useQuery(liveQueryOptions(source))`. */
export function liveQueryOptions<S, D>(source: LiveQuerySource<S, D>) {
  return queryOptions<S, Error, S, QueryKey>({
    queryKey: source.queryKey,
    queryFn: ({ client }) => startFollowing(client, source),
    // Pushed deltas keep it fresh; followLive does the retrying.
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/**
 * Adds what a call just made to a live list, which the server's delta may not have
 * reached yet. One that is there already is newer than the call's answer, and stays.
 */
export function addMade<T extends { id: string }>(
  client: QueryClient,
  { queryKey }: { queryKey: QueryKey },
  made: T,
): void {
  client.setQueryData<T[]>(queryKey, (list) =>
    list && !list.some(({ id }) => id === made.id) ? [...list, made] : list,
  );
}

/** An oRPC subscription call as the iterable `open` returns. */
export async function* streamOf<T>(events: Promise<AsyncIterable<T>>): AsyncGenerator<T> {
  yield* await events;
}
