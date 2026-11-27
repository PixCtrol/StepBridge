# Tools

Builders for the assets this repository and the project page share. These run
offline; nothing here is imported by the library.

| Planned | What it does |
| :-- | :-- |
| `make_figures.py` | paper figure PDFs to the WebP files in `assets/figures/` |
| `make_tables.py` | VBench rows to the Markdown tables in the README |
| `trim_videos.sh` | normalises the comparison clips used on the project page |

The banner and wordmark builders already live in `assets/scripts/`, next to the
fonts they need, so the art can be regenerated from a clean checkout:

```bash
python assets/scripts/make_banner.py     # banner-glow.png
python assets/scripts/make_type_svg.py   # wordmark / subtitle SVGs
python assets/scripts/make_lockup.py     # one-line lockup
```

---

**Status.** The folder is a placeholder for the asset builders that ship with
the code. See the [repository README](../README.md) for the method and results.
