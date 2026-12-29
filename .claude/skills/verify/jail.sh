#!/bin/bash
# Linux only. run.sh starts it inside new namespaces: jail.sh <work folder> <read-only path>... -- <command>...
# Builds an empty root, mounts only what the run needs, leaves the host's file system for good, drops every
# capability and runs the command. Any step that fails ends 2 (INCONCLUSIVE): never a run with a weaker block.
set -uo pipefail
stop() { echo "INCONCLUSIVE: jail: $*"; exit 2; }

WORK="$1"
shift
RO=()
while [ "$1" != "--" ]; do RO+=("$1"); shift; done
shift

R="$WORK/root"
mkdir -p "$R" && mount -t tmpfs -o mode=755 tmpfs "$R" || stop "no tmpfs"

# Read-only with everything mounted below it, keeping the flags each mount already has: the kernel refuses to drop them.
ro() {
  local flags target
  if [ -d "$1" ]; then mkdir -p "$R$1"; else mkdir -p "$R$(dirname "$1")" && : >"$R$1"; fi || stop "cannot create $1"
  mount --rbind "$1" "$R$1" || stop "cannot mount $1"
  while IFS= read -r target; do
    flags="$(findmnt -nro OPTIONS --mountpoint "$target" | tail -1 | tr ',' '\n' | grep -xE 'nosuid|nodev|noexec|noatime|nodiratime|relatime' | paste -sd, -)"
    mount -o "remount,bind,ro${flags:+,$flags}" "$target" || stop "cannot make $target read-only"
  done <<<"$(findmnt -Rnro TARGET --mountpoint "$R$1")"
}
ro /usr
for d in /bin /sbin /lib /lib32 /lib64; do
  if [ -L "$d" ]; then cp -P "$d" "$R$d" || stop "cannot link $d"; elif [ -d "$d" ]; then ro "$d"; fi
done
for d in ${RO[@]+"${RO[@]}"}; do
  ro "$d"
  # Node outside /usr: only its binary and npm are mounted, so the npm and npx commands are linked here.
  case "$d" in
    */lib/node_modules/npm) ln -s ../lib/node_modules/npm/bin/npm-cli.js "$R${d%/lib/node_modules/npm}/bin/npm" || stop "cannot link npm"
      ln -s ../lib/node_modules/npm/bin/npx-cli.js "$R${d%/lib/node_modules/npm}/bin/npx" || stop "cannot link npx" ;;
  esac
done

# Only the parts of /etc that programs need to start and draw text.
mkdir -p "$R/etc" "$R/dev/shm" "$R/proc" "$R/old" || stop "cannot create folders"
for f in passwd group nsswitch.conf ld.so.cache ld.so.conf ld.so.conf.d alternatives fonts localtime; do
  if [ -e "/etc/$f" ]; then cp -rd --preserve=mode "/etc/$f" "$R/etc/$f" || stop "cannot copy /etc/$f"; fi
done
echo "127.0.0.1 localhost" >"$R/etc/hosts"
for f in null zero full random urandom; do
  : >"$R/dev/$f" && mount --bind "/dev/$f" "$R/dev/$f" || stop "cannot mount /dev/$f"
done
ln -s /proc/self/fd "$R/dev/fd"
mount -t tmpfs -o mode=1777 tmpfs "$R/dev/shm" || stop "no /dev/shm"
# A fresh /proc: the host's would show other processes and their environment. Read-only, because user id 0 may write
# kernel settings in /proc/sys even without capabilities.
mount -t proc proc "$R/proc" && mount -o remount,bind,ro "$R/proc" || stop "no private /proc"

for d in app home tmp evidence; do
  mkdir -p "$R$WORK/$d" && mount --bind "$WORK/$d" "$R$WORK/$d" || stop "cannot mount the work folder"
done

# The new network namespace has only a loopback, and it starts down.
if command -v ip >/dev/null; then ip link set lo up; else
  python3 -c 'import fcntl,socket,struct; fcntl.ioctl(socket.socket(), 0x8914, struct.pack("16sH14x", b"lo", 1))'
fi || stop "cannot start the private loopback"

cd "$R" && pivot_root . old && cd / && umount -l /old && rmdir /old || stop "cannot leave the host file system"
mount -o remount,bind,ro / || stop "cannot make the root read-only"
cd "$WORK/app" || stop "no work folder"
# Nothing the caller left open comes along.
for fd in /proc/self/fd/*; do
  fd="${fd##*/}"
  if [ "$fd" -gt 2 ] && [ "$fd" != 255 ]; then eval "exec $fd>&-"; fi
done
exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs "$@"
