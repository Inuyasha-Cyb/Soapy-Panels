# Linux export replacement

PNG, JPEG, GIF, and MP4 destination writes use `app/main/export-atomic.js`.
The image IPC writer supplies its encoded buffer. The MP4 staging writer copies
its completed private staging file through the same destination-writing helper.

An existing destination is never truncated. The helper checks that it is a writable
regular file, creates a private `.soapy-export-*` directory beside it, and writes
`output.tmp` there. Keeping the temporary output on the destination filesystem
allows a final atomic rename even when the user's export folder is on another drive.
Short writes are retried. Before replacing the existing name, all writes, permission
updates, file synchronization, and close must succeed. The destination's identity,
size, and modification/change timestamps are checked again before replacement.

The temporary directory is mode 0700, and its initial file is mode 0600. Existing
owner, group, and ordinary permission bits are preserved; inability to preserve
them fails the export before replacement. Symlink and non-regular destinations are
rejected. Atomic replacement creates a new inode; it does not modify other hard
links to the old file, and does not copy extended ACLs or other extended metadata.

New filenames are published using an exclusive hard link. Where the filesystem
does not support hard links, an exclusive copy of the already completed temporary
file is used instead. Neither path overwrites a concurrently created destination.
Automatic-name collisions continue through the existing numbered-name retry logic.
The exclusive-copy fallback for new files is not an atomic publication guarantee;
the atomic replacement guarantee applies to pre-existing files.

Normal failure or success removes the temporary directory. Cleanup failure is
logged without masking the original error or reporting a committed replacement as
failed. A forcibly killed process can leave a private `.soapy-export-*` directory
beside the destination; the old export is still intact if replacement did not occur.
These external temporary directories are not swept from arbitrary user folders at
startup. After closing the app, an abandoned directory can be removed manually.
Replacement requires enough destination space for the complete new file while the
old one still exists, plus write access to the containing directory. This does not
claim protection against hardware failure or power-loss behavior of every filesystem.

Regression coverage:

- `test/unit/export-atomic.test.js`: partial writes, sync/close/rename failures,
  successful replacement, modes, destination changes, name collisions, unsupported
  hard links, and cleanup failure.
- `test/unit/export-privacy.test.js`: streamed MP4 preservation on failed copy,
  existing permissions, collisions, private staging, and cleanup.
- `test/integration/export-overwrite-crash.test.js`: SIGKILL during replacement
  writing preserves the old file and leaves only private incomplete output.
- `test/e2e/export-overwrite.test.js`: real Electron IPC paths for PNG/JPEG/GIF/MP4,
  injected disk-full errors after partial writes, unchanged old bytes, and a
  successful retry. The file chooser is simulated; file writing and IPC are real.
