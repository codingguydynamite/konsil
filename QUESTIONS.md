# Resolved questions

T20. Edit the opened folder's `.gitignore` with workspace-relative entries. Git's private `info/exclude` retains repository-root-relative entries. Approved by the user.

## Open questions

T33 (from T09). Should the empty-remote integration test pass a synthetic Git identity to `PrivateRepo.connect`? It configures an identity in the bare remote, which its clones do not inherit. The hosted workflow supplies a test identity for `npm run check` so the existing test can run on a clean runner.
