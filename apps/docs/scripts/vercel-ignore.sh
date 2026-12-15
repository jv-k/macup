#!/bin/sh
# Vercel's Ignored Build Step for the docs site: exit 0 skips the build, exit 1
# builds. Vercel runs it from apps/docs, so `.` is the docs app.
#
# Vercel's Git integration deploys only `main` (git.deploymentEnabled in
# vercel.json). There, build only when a file under apps/docs changed since
# the last good deploy. A CLI change that alters the generated reference
# reaches the site with the next docs change. Previews come from the Docs
# preview workflow, for pull requests to main, so any other ref builds.

if [ "${VERCEL_GIT_COMMIT_REF}" != "main" ]; then
  echo "Not main: build."
  exit 1
fi

base="${VERCEL_GIT_PREVIOUS_SHA}"
# A first deploy has no previous SHA, and a shallow clone may not hold it:
# build rather than guess.
if [ -z "${base}" ] || ! git cat-file -e "${base}^{commit}" 2>/dev/null; then
  echo "No previous deploy to compare with: build."
  exit 1
fi

if git diff --quiet "${base}" HEAD -- .; then
  echo "No change under apps/docs since ${base}: skip."
  exit 0
fi
echo "apps/docs changed since ${base}: build."
exit 1
