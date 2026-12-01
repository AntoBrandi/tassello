#!/usr/bin/env bash
# Test people and groups of the CORP.EXAMPLE domain (development only), run
# in the samba container once it answers. "Robot Operators" holds the group
# "Field Team", so that bob is an operator through a nested group.
set -euo pipefail

user() { samba-tool user show "$1" >/dev/null 2>&1 || samba-tool user create "$1" "$2" --given-name="$3" --surname="$4" >/dev/null; }
group() { samba-tool group show "$1" >/dev/null 2>&1 || samba-tool group add "$1" >/dev/null; }

user ada 'Ada-password-1' Ada Admin
user bob 'Bob-password-1' Bob Fieldman
user cid 'Cid-password-1' Cid Nogroup
user dan 'Dan-password-1' Dan Disabled
# The service account Tassello searches the directory with
user svc-tassello 'Svc-password-1' Service Tassello

group 'Robot Admins'
group 'Robot Operators'
group 'Field Team'
samba-tool group addmembers 'Robot Admins' ada >/dev/null 2>&1 || true
samba-tool group addmembers 'Robot Admins' dan >/dev/null 2>&1 || true
samba-tool group addmembers 'Field Team' bob >/dev/null 2>&1 || true
samba-tool group addmembers 'Robot Operators' 'Field Team' >/dev/null 2>&1 || true
samba-tool user disable dan >/dev/null
echo seeded
