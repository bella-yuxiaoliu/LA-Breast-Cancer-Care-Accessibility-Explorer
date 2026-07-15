# Project Startup Guide

## Project Introduction

The **LA Breast Cancer Care Accessibility Explorer** is an interactive dashboard that visualizes breast cancer care accessibility across LA County. It combines CalEnviroScreen 4.0 environmental data, census tract demographics, and medical/living resource datasets into a composite accessibility index, so users can explore a multi-layer accessibility map, validate the index against real screening/mortality/incidence outcomes, browse nearby facilities and patient resources for a selected tract, and interact with an embedded 3D tumor-placement viewer. Built as a DSCI 554 (USC) group project.

**Live demo:** https://bella-yuxiaoliu.github.io/LA-Breast-Cancer-Care-Accessibility-Explorer/

This repo contains a Vite + Vue3 front-end app:

- `map_dashboard`: LA Breast Cancer Care Accessibility Explorer (includes an embedded 3D tumor-placement viewer tab)

## Environment

- Recommended: Node.js 18+
- npm (installed with Node)

## How to Run

```bash
cd map_dashboard
npm install
npm run dev
```

The terminal will show the local URL. Data files already live in `map_dashboard/public/data/`; the ones actually read by the app are:

- `la_tracts.geojson`
- `la_tract_metrics_final.csv`
- `la_facilities_real.csv`
- `la_living_resources.csv`
- `la_parks_real.csv`
- `la_mortality_ai_regions.csv`
- `la_outcome_incidence_ctazone.csv`
- `la_outcome_mortality_2018_22.csv`
- `la_tract_outcomes.csv`
- `la_incidence_zone_ai.csv`
- `all_data_and_process.zip` (raw/intermediate data archive; see `map_dashboard/DATA_PIPELINE.md`)

## Script Quick Reference

- `npm run dev`: start the dev server
- `npm run build`: production build
- `npm run preview`: preview the build output
- `npm test`: run the Vitest test suite
- `npm run deploy`: build and publish `docs/` to GitHub Pages
