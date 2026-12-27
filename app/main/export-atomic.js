const fs = require('node:fs');
const path = require('node:path');

function changedTarget() {
  return Object.assign(new Error('Export destination changed. Please select it again.'), {
    code: 'EXPORT_TARGET_CHANGED',
  });
}

function sameFile(a, b) {
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size &&
    a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
}

async function writeAll(handle, buffer) {
  let offset = 0;
  while (offset < buffer.length) {
    const { bytesWritten } = await handle.write(buffer, offset, buffer.length - offset, null);
    if (!bytesWritten) throw new Error('Unable to write exported file.');
    offset += bytesWritten;
  }
}

// Keep the previous destination untouched until every write, sync and close has
// succeeded. A sibling temporary directory puts the final rename on the same
// filesystem, even when the selected destination is on another drive.
async function writeExportAtomically(destination, write, options = {}) {
  const fileSystem = options.fs || fs;
  const io = fileSystem.promises;
  const constants = fileSystem.constants;
  let previous;
  try {
    previous = await io.lstat(destination);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (previous) {
    if (options.automatic)
      throw Object.assign(new Error('Export destination already exists.'), { code: 'EEXIST' });
    if (!previous.isFile() || previous.isSymbolicLink()) throw changedTarget();
    // Atomic replacement needs directory permission; retain the old writer's
    // requirement that the selected existing file itself is writable as well.
    const check = await io.open(destination,
      constants.O_WRONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
    try {
      if (!sameFile(previous, await check.stat())) throw changedTarget();
    } finally {
      await check.close();
    }
  }

  let directory, output;
  try {
    directory = await io.mkdtemp(path.join(path.dirname(destination), '.soapy-export-'));
    await io.chmod(directory, 0o700);
    const temporary = path.join(directory, 'output.tmp');
    output = await io.open(temporary, 'wx', 0o600);
    await output.chmod(0o600);
    await write(output);
    if (previous) {
      const current = await output.stat();
      if (current.uid !== previous.uid || current.gid !== previous.gid)
        await output.chown(previous.uid, previous.gid);
      await output.chmod(previous.mode & 0o777);
    }
    await output.sync();
    await output.close();
    output = null;

    if (previous) {
      if (!sameFile(previous, await io.lstat(destination))) throw changedTarget();
      await io.rename(temporary, destination);
    } else {
      // Publishing a new name must never overwrite a file that appeared while
      // encoding. link is atomic and exclusive. Filesystems without hard links
      // can copy the completed file exclusively; existing files stay protected.
      try {
        await io.link(temporary, destination);
      } catch (error) {
        if (!['ENOTSUP', 'EOPNOTSUPP', 'EPERM', 'ENOSYS'].includes(error.code)) throw error;
        await io.copyFile(temporary, destination, constants.COPYFILE_EXCL);
      }
    }
  } finally {
    // Cleanup must not turn a completed replacement into a reported failure or
    // hide the original disk error. A crash may leave this private directory.
    if (output) await output.close().catch(() => {});
    if (directory) {
      await io.rm(directory, { recursive: true, force: true }).catch(error => {
        if (options.log) options.log('Export destination cleanup deferred', error.code || 'IO_ERROR');
      });
    }
  }
}

module.exports = { writeExportAtomically, writeAll };
