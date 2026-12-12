// How the web app's local stores key a Workspace's file: drafts, a diff
// tab's side. One spelling, `<workspaceId>/<path>`, which stored drafts
// already use. (A checkout's file, a Project's included, is keyed by its
// Monaco model path: `fileModelPath` in files-query.ts.)

export function workspaceFileKey(workspaceId: string, path: string): string {
  return `${workspaceId}/${path}`;
}
