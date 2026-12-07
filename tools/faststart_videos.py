"""Move the MP4 index to the front of every clip (lossless).

The clips were written with `moov` at the end of the file:

    13b-dmd__combined-000008-mp4.mp4
      mdat at 44         moov at 3211785        size 3213523

A browser cannot start decoding until it has read `moov`, and with the index at
the end that means fetching essentially the whole file first. Measured effect:
ten seconds before the first frame on a cold cache, which is exactly the
"it takes forever to start" report.

`-c copy -movflags +faststart` rewrites only the container: the video and audio
payloads are copied byte for byte, so there is no quality loss and no generation
loss, and the file size is unchanged to within a few hundred bytes.

Run: python tools/faststart_videos.py [--check]
"""

import json
import os
import shutil
import subprocess
import sys

import imageio_ffmpeg

SITE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VIDEOS = os.path.join(SITE, "assets", "videos")
EXE = imageio_ffmpeg.get_ffmpeg_exe()


def moov_offset(path):
    with open(path, "rb") as fh:
        data = fh.read()
    moov = data.find(b"moov")
    mdat = data.find(b"mdat")
    return moov, mdat


def fix(path):
    before_size = os.path.getsize(path)
    moov_before, mdat_before = moov_offset(path)
    if moov_before != -1 and mdat_before != -1 and moov_before < mdat_before:
        return "already"

    tmp = path + ".tmp.mp4"
    r = subprocess.run(
        [EXE, "-y", "-loglevel", "error", "-i", path,
         "-c", "copy", "-movflags", "+faststart", tmp],
        capture_output=True, text=True,
    )
    if r.returncode != 0 or not os.path.exists(tmp):
        if os.path.exists(tmp):
            os.remove(tmp)
        return "FAILED " + (r.stderr.strip().splitlines() or ["?"])[-1][:80]

    moov_after, mdat_after = moov_offset(tmp)
    if not (moov_after != -1 and mdat_after != -1 and moov_after < mdat_after):
        os.remove(tmp)
        return "FAILED index still at end"

    # payload identical size is a good sanity check for a stream copy
    after_size = os.path.getsize(tmp)
    if abs(after_size - before_size) > 4096:
        os.remove(tmp)
        return f"FAILED size drift {before_size}->{after_size}"

    shutil.move(tmp, path)
    return "ok"


def main():
    check = "--check" in sys.argv
    clips = []
    for group in ("2step", "4step", "multiseed"):
        d = os.path.join(VIDEOS, group)
        if not os.path.isdir(d):
            continue
        for name in sorted(os.listdir(d)):
            if name.lower().endswith(".mp4"):
                clips.append(os.path.join(d, name))

    counts = {}
    for path in clips:
        rel = os.path.relpath(path, VIDEOS)
        moov, mdat = moov_offset(path)
        ok = moov != -1 and mdat != -1 and moov < mdat
        if check:
            if not ok:
                print(f"  needs faststart: {rel}  (moov {moov} mdat {mdat})")
            counts["bad" if not ok else "good"] = counts.get("bad" if not ok else "good", 0) + 1
            continue
        status = fix(path)
        key = status.split()[0]
        counts[key] = counts.get(key, 0) + 1
        if status not in ("ok", "already"):
            print(f"  {rel}: {status}")

    print(f"{len(clips)} clips -> {counts}")
    return 1 if counts.get("FAILED") else 0


sys.exit(main())
