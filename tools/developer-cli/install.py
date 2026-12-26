"""Private helper for the npm CLI. All destination operations use inherited fd 3."""

import base64
import ctypes
import errno
import json
import os
import re
import stat
import sys
from contextlib import ExitStack

DIRECTORY = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW


def exclusive_rename():
    if sys.platform == "darwin":
        function = ctypes.CDLL("/usr/lib/libSystem.B.dylib", use_errno=True).renameatx_np
        flag = 4  # RENAME_EXCL
    else:
        raise NotImplementedError
    function.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
    function.restype = ctypes.c_int

    def move(source, destination, name):
        if function(source, b"site", destination, name.encode("ascii"), flag):
            raise OSError(ctypes.get_errno(), "exclusive rename failed")

    return move


def same(parent, name, fd):
    entry = os.stat(name, dir_fd=parent, follow_symlinks=False)
    return os.path.samestat(entry, os.fstat(fd))


def install(parent, cwd, target, files):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", target):
        return 2
    move = exclusive_rename()

    def current():
        return os.getcwd() == cwd and os.path.samestat(os.stat("."), os.fstat(parent))

    if not current():
        return 2
    temporary = "/private/tmp"
    with ExitStack() as stack:
        def opened(directory, name, flags=DIRECTORY):
            fd = os.open(name, flags, 0o600, dir_fd=directory)
            stack.callback(os.close, fd)
            return fd

        base = opened(None, temporary)
        info = os.fstat(base)
        if info.st_uid or not info.st_mode & stat.S_ISVTX or info.st_dev != os.fstat(parent).st_dev:
            return 2
        private = ".wiblet-init-" + os.urandom(20).hex()
        # Track only entries we created. Never recurse into a replacement on failure.
        made = []
        installed = False

        def directory(at, name):
            os.mkdir(name, 0o700, dir_fd=at)
            fd = opened(at, name)
            info = os.fstat(fd)
            if info.st_uid != os.geteuid() or info.st_mode & 0o077:
                raise PermissionError
            made.append((at, name, fd, os.rmdir))
            return fd

        try:
            container = directory(base, private)
            root = directory(container, "site")
            folders = {"": root}
            for path in ("docs", "template", "template/pages"):
                prefix, _, name = path.rpartition("/")
                folders[path] = directory(folders[prefix], name)
            for path, content in files.items():
                prefix, _, name = path.rpartition("/")
                if not re.fullmatch(r"[a-zA-Z0-9_.-]+", name) or name in (".", ".."):
                    raise ValueError
                at = folders[prefix]
                fd = opened(at, name, os.O_RDWR | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW)
                made.append((at, name, fd, os.unlink))
                if os.write(fd, content) != len(content) or os.pread(fd, len(content) + 1, 0) != content:
                    raise OSError
            for path, fd in folders.items():
                expected = {p.rpartition("/")[2] for p in (*files, *folders) if p and p.rpartition("/")[0] == path}
                if set(os.listdir(fd)) != expected:
                    raise OSError
            if not current() or not all(same(at, name, fd) for at, name, fd, _ in made):
                raise OSError
            try:
                move(container, parent, target)
            except OSError as error:
                if error.errno in (errno.EEXIST, errno.ENOTEMPTY):
                    return 4
                if error.errno in (errno.ENOSYS, errno.ENOTSUP, errno.EXDEV, errno.EINVAL):
                    return 2
                raise
            installed = True
            # Never write through or roll back the public name, even on a lost acknowledgement.
            if not current() or not same(parent, target, root):
                return 6
            return 0
        except (OSError, ValueError, KeyError):
            return 6 if installed else 1
        finally:
            # After the move, only the empty private container still belongs to us.
            for at, name, fd, remove in reversed(made[:1] if installed else made):
                if not same(at, name, fd):
                    raise OSError
                remove(name, dir_fd=at)


if __name__ == "__main__":
    try:
        request = json.load(sys.stdin)
        data = {key: base64.b64decode(value, validate=True) for key, value in request["files"].items()}
        status = install(3, request["cwd"], request["target"], data)
    except (AttributeError, NotImplementedError):
        status = 2
    except Exception:
        status = 6
    if status == 0:
        print("installed")
    sys.exit(status)
