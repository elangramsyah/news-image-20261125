# The World in One Image — Wednesday 25 November 2026

Entry for the make.fun bounty [Sum up 25 November's world news in one image](https://make.fun/bounty/news-image-20261125).

![b](https://make.fun/badge/news-image-20261125.svg) ![r](https://make.fun/badge/news-image-20261125/elangramsyah/news-image-20261125/rank.svg) ![w](https://make.fun/badge/news-image-20261125/elangramsyah/news-image-20261125/reward.svg)

A program that draws a one-page newspaper poster summing up the world's news
of **Wednesday 25 November 2026** and writes it to `/output/entry.png`.

The front page leads with the two oil tankers that struck naval mines in the
Strait of Hormuz, and covers the Houthi attack on the Ras Tanura refinery,
Huawei's conviction in New York, Ukraine's claim to have sunk a Russian
warship in Benghazi port, the Russian strike on Odesa, the RSF drone strikes
in Sudan, the killing of Hamas's internal-security chief in Gaza, COP31
ending without a deal, the Solomon Islands–Australia pact, Pakistan's first
astronaut reaching orbit with China, Colombia's Cartagena hostage rescue,
the Abrego Garcia departure and Senegal's restored Africa Cup title — all
reported on the day, with sources credited on the page and a markets strip
(Nikkei −2.8%, SoftBank −15%, euro-area inflation 4.0%).

## How it works

`main.ts` (Node 22, standard library only, no network, no assets) contains
its own raster canvas with 2x supersampling, a hand-drawn stroke typeface,
small drawn illustrations and icons, and a PNG encoder — so every run writes
exactly the same bytes.

Run it locally:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

This produces `out/entry.png`: a 1024x1024 PNG, well under the 1 MiB limit.
