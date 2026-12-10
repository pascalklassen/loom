#!/bin/bash
# The deb's after-remove script (plan step 7.5): electron-builder 26's own,
# for the /usr/bin/loom link deb-after-install.sh makes. An upgrade runs it
# too, and the new package's after-install makes the link again.

app='/opt/${sanitizedProductName}'

# Only Loom's own link: something else may have taken the name since.
if [ "$(readlink /usr/bin/loom)" = "$app/resources/bin/loom" ]; then
    rm -f /usr/bin/loom
fi

profile='/etc/apparmor.d/${executable}'

# Unload the AppArmor profile before deleting it, so it isn't left enforced
# until the next reboot; not in a chroot.
if [ -f "$profile" ]; then
  if apparmor_status --enabled > /dev/null 2>&1; then
    if ! { [ -x '/usr/bin/ischroot' ] && /usr/bin/ischroot; } && hash apparmor_parser 2>/dev/null; then
      apparmor_parser --remove "$profile" || true
    fi
  fi
  rm -f "$profile"
fi
