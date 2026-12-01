"""Stamp index.html with a content hash on every local css/js reference.

Why this exists: the gallery stylesheet and script were edited through several
deploys while their `?v=` stayed at 3. A browser that had cached `gallery.css?v=3`
kept serving the *first* version of that file, so new markup got old rules and
whole sections rendered empty. Fresh profiles (and the QA harness) never see it,
which is exactly what makes the bug so confusing to diagnose.

So the version is no longer hand-maintained: it is derived from the file's own
bytes. Run this before pushing, or from a pre-push hook.

    python tools/stamp_assets.py           # rewrite
    python tools/stamp_assets.py --check   # exit 1 if anything is stale
"""

import hashlib
import os
import re
import sys

SITE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HTML = os.path.join(SITE, "index.html")

# href="assets/css/style.css"  |  src="assets/js/main.js?v=12"
PATTERN = re.compile(r'(?P<attr>href|src)="(?P<path>assets/(?:css|js)/[^"?]+)(?:\?v=[^"]*)?"')


def digest(rel):
    p = os.path.join(SITE, rel.replace("/", os.sep))
    with open(p, "rb") as fh:
        return hashlib.sha1(fh.read()).hexdigest()[:8]


def main():
    check = "--check" in sys.argv
    html = open(HTML, encoding="utf-8").read()

    changed, stale = [], []

    def repl(m):
        rel = m.group("path")
        v = digest(rel)
        wanted = f'{m.group("attr")}="{rel}?v={v}"'
        if m.group(0) != wanted:
            changed.append((rel, m.group(0), wanted))
        return wanted

    new_html = PATTERN.sub(repl, html)

    if check:
        if changed:
            print("stale references:")
            for rel, old, new in changed:
                print(f"  {rel}\n    {old}\n -> {new}")
            return 1
        print("all local css/js references are stamped")
        return 0

    if not changed:
        print("nothing to stamp")
        return 0

    open(HTML, "w", encoding="utf-8", newline="\n").write(new_html)
    print(f"stamped {len(changed)} reference(s):")
    for rel, old, new in changed:
        print(f"  {rel} -> {new.split('v=')[-1].strip(chr(34))}")
    return 0


sys.exit(main())
