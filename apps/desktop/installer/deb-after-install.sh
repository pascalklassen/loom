#!/bin/bash
# The deb's after-install script (plan step 7.5): electron-builder 26's own,
# with one change. /usr/bin/loom is the `loom` command (resources/bin/loom),
# not the app's binary, which the desktop entry starts by its full path.
# electron-builder fills in ${sanitizedProductName}; shell variables here are
# written $NAME, since it refuses any braced name it does not know.

app='/opt/${sanitizedProductName}'

# A link from an older package that pointed at the binary, through
# update-alternatives, goes first.
if type update-alternatives >/dev/null 2>&1; then
    update-alternatives --remove '${executable}' "$app/${executable}" >/dev/null 2>&1 || true
fi
ln -sf "$app/resources/bin/loom" /usr/bin/loom

# Check if user namespaces are supported by the kernel and working with a quick test:
if ! { [[ -L /proc/self/ns/user ]] && unshare --user true; }; then
    # Use SUID chrome-sandbox only on systems without user namespaces:
    chmod 4755 "$app/chrome-sandbox" || true
else
    chmod 0755 "$app/chrome-sandbox" || true
fi

if hash update-mime-database 2>/dev/null; then
    update-mime-database /usr/share/mime || true
fi

if hash update-desktop-database 2>/dev/null; then
    update-desktop-database /usr/share/applications || true
fi

# The AppArmor profile that lets Chromium's sandbox use user namespaces on
# Ubuntu 24.04 and later; skipped where AppArmor can't read it (22.04).
if apparmor_status --enabled > /dev/null 2>&1; then
  source_profile="$app/resources/apparmor-profile"
  target_profile='/etc/apparmor.d/${executable}'
  if apparmor_parser --skip-kernel-load --debug "$source_profile" > /dev/null 2>&1; then
    cp -f "$source_profile" "$target_profile"
    # Not in a chroot, where live updating makes no sense.
    if ! { [ -x '/usr/bin/ischroot' ] && /usr/bin/ischroot; } && hash apparmor_parser 2>/dev/null; then
      apparmor_parser --replace --write-cache --skip-read-cache "$target_profile"
    fi
  else
    echo "Skipping the installation of the AppArmor profile as this version of AppArmor does not seem to support the bundled profile"
  fi
fi
