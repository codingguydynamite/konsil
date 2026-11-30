# Resolved questions

T20. Edit the opened folder's `.gitignore` with workspace-relative entries. Git's private `info/exclude` retains repository-root-relative entries. Approved by the user.

## Open questions

T33 (from T09). Should the empty-remote integration test pass a synthetic Git identity to `PrivateRepo.connect`? It configures an identity in the bare remote, which its clones do not inherit. The hosted workflow supplies a test identity for `npm run check` so the existing test can run on a clean runner.

T39 and T40 verification. Can the full check and desktop smoke test run on a host with access to the local Git transport, symlink creation, loopback HTTP, and desktop VS Code? The same 81 tests failed before and after both changes in the Windows sandbox. Only the full verification remains blocked.

T41 verification. Can the previous UI assertions be updated for the requested two-side conflict view? `conflict-blocks.test.ts` expects a visible baseline section and its line offsets. `conflict-comparison.test.ts`, `conflict-preview.test.ts`, and `native-conflict-review.test.ts` expect the old side labels. `review-model.test.ts` expects the old delete-conflict labels. The desktop `conflict-flow.ts` looks up the old CodeLens labels. The earlier tests were left intact. The same 81 environment failures and the desktop startup restriction still apply.

Repository cleanup. Can the obsolete `ConflictBlock.base` field be removed when the T41 assertions and fixtures are updated? The parser now returns an empty value for the field. The merge engine still uses the baseline for three-way merges.
