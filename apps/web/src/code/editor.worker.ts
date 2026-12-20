// Monaco's editor worker, which computes diffs. Imported by its bare name, so
// in dev Vite serves the pre-bundled copy (optimizeDeps.include): imported
// straight from the package, the worker fetched its 89 modules one by one on
// every start, slow enough on a busy machine to fail the diff stories.

// Run for its side effect: it starts the worker.
// oxlint-disable-next-line import/no-unassigned-import
import "monaco-editor/editor/editor.worker";
