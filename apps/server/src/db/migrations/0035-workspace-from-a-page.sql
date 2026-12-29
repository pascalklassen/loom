-- raises-write-floor
-- A Page is a Source too: `workspaces.source` is then `{"kind":"page","pageId":…}`, a
-- kind an earlier build can't show. It is the Source of at most one open Workspace, and
-- this index alone holds that, whoever asks at the same moment. The states that are over
-- are those `workspaceStateFacts` calls `ended` (packages/contract).
CREATE UNIQUE INDEX one_open_workspace_of_a_page
  ON workspaces (json_extract(source, '$.pageId'))
  WHERE json_extract(source, '$.kind') = 'page' AND state NOT IN ('closed', 'failed');
