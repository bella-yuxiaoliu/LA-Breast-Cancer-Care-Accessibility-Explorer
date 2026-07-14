# Data Pipeline Notes

This document was recovered from `DATA_README.md`, which was previously only
shipped inside `public/data/all_data_and_process.zip` (a deployed static
asset) rather than being visible in the repo. It describes where each data
file comes from and how the files in `public/data/` relate to each other.

The referenced ETL notebook (`a.ipynb` per the text below) was never checked
into this repo — only an empty placeholder (`b.ipynb`, 0 bytes, still inside
the zip) and an empty `build_validation_data.ipynb` existed, neither of which
contains any code. Treat the pipeline below as the source of truth for how
the data *should* be regenerated; the actual transformation scripts would
need to be rewritten from scratch.

Two crosswalk tables (`la_tract_to_mortality_region.csv`,
`la_tract_to_ctazone.csv`) require a manual step in QGIS and are not
reproducible from a script alone.

---

# LA Breast Cancer Accessibility – 数据说明

本文件夹包含本项目用到的所有原始数据和整理后的中间数据。前端 Vue 应用只会直接读取其中少数几张 `*.csv` 和 `la_tracts.geojson`。

## 目录结构与文件分类

### 1. 地理边界与基础指标

- `la_tracts.geojson`：LA County census tracts 边界，多边形图层。
- `la_tract_metrics_final.csv`：每个 tract 的环境、脆弱性、健康负担、社会经济、医疗/生活资源、综合可达性 (Accessibility Index) 等指标。
- `la_living_resources.csv`：生活资源点位（超市、公交等），主要用于地图上的 Living resources 图层。
- `la_facilities.csv`：早期版本的虚拟医疗资源列表（demo 用），前端最终应改用 `la_facilities_real.csv`。

### 2. PLACES 及 tract 级 outcome

- `la_tract_mammography_2023.csv`：从 CDC PLACES 筛选出的 LA County census tract 级乳腺癌筛查率（50–74 岁女性），包含原始 prevalence 与置信区间等。
- `la_tract_outcomes.csv`：在 tract 层级合并后的 outcome 表 (geoid + population + 环境指标 + PLACES 乳腺癌筛查率)。

### 3. 死亡率相关

- `Female_Breast_Cancer_Deaths_-5844524699825376503.csv`：从 LA County Data Portal 下载的原始女性乳腺癌死亡率表，包含多种地理类型 (Geography Type)。
- `la_outcome_mortality_2018_22.csv`：从上述原始表中抽取的 LA County 女性乳腺癌 2018–2022 死亡率：`geography_id`, `geography_type`, `name`, `bc_mortality_2018_22`, `bc_mortality_lcl`, `bc_mortality_ucl`。
- `la_tract_to_mortality_region.csv`（*需在 QGIS 中生成*）：crosswalk 表，连接 `geoid`（tract）与 `geography_id`（DPH 区域），用于把 tract 级 AI 聚合到区域级。
- `la_mortality_ai_regions.csv`：区域级的 **outcome + AI** 表，是前端 `ValidationMortality.vue` 用到的数据：在 `la_outcome_mortality_2018_22.csv` 基础上增加 `ai_mean`, `ai_q1`, `ai_q3`, `n_tracts`, `population_total` 等列。如果还未生成 crosswalk，AI 列会是空值。

### 4. California Health Maps – 发病率

- `californiahealthmaps_ctazone_all.csv`：California Health Maps 提供的 CTA zone 级所有癌种发病率。
- `californiahealthmaps_mssa_all.csv` / `californiahealthmaps_county_all.csv` / `californiahealthmaps_congress_all.csv` / `californiahealthmaps_statewide_all.csv`：同一套数据在其他空间分辨率下的版本，当前项目主要使用 CTA zone 版本。
- `californiahealthmaps_info.txt`：字段说明，包括 AAIR、LCI、UCI 等的定义。
- `la_outcome_incidence_ctazone.csv`：从 `ctazone_all` 筛选出的 LA County 女性乳腺癌发病率子集（CTA zone 粒度）：`area_id`, `counties`, `cities`, `bc_aair_5yr`, `bc_aair_lcl`, `bc_aair_ucl`。
- `la_tract_to_ctazone.csv`（*需在 QGIS 中生成*）：crosswalk 表，连接 `geoid`（tract）与 `area_id`（CTA zone），用于把 AI 聚合到 CTA zone。
- `la_incidence_zone_ai.csv`：CTA zone 级 **发病率 + AI** 表，是 `ValidationIncidence.vue` 的输入：`area_id`, `area_name`/`cities`, `bc_aair_5yr`, `bc_aair_lcl`, `bc_aair_ucl`, `ai_mean`, `ai_q1`, `ai_q3`, `n_tracts`, `population_total`。当前 145 个 zone 的 `ai_mean`/`ai_q1`/`ai_q3`/`n_tracts`/`population_total` 列全部为空（`la_tract_to_ctazone.csv` crosswalk 尚未生成），因此 `bc_aair_5yr` 等发病率原始值虽已就绪，前端的 AI-vs-发病率散点图暂时没有可绘制的点。

### 5. 医疗资源 / 设施相关

- `CDPH_Healthcare_Facilities_-8228126298329846052.csv`：California Department of Public Health 医疗机构列表（含经纬度、设施类型等）。
- `CDPH_Healthcare_Facilities_-50138541650...csv`：相同数据的另一导出版本，通常不需要。
- `la_health_centers.csv`：HRSA 健康中心 (FQHC) 原始导出。
- `la_health_centers_scored.csv`：在 HRSA 原始数据基础上增加了访问性 / BCSS 等指标的版本。
- `CMS Provider Data Catalog.csv`：CMS 医院质量数据，包括 overall star rating 等。
- `la_mammography_facilities_zip_filtered.csv`：FDA MQSA 乳腺 X 线筛查点，带 ZIP code，尚未 geocode 到经纬度（可以用于以后标记 `has_mammography`）。
- `la_facilities_real.csv`：把 CDPH + CMS + HRSA 合并后的真实癌症相关医疗资源表，含医院和健康中心，经纬度、质量得分 (quality_score) 以及综合 BCSS (bcss_score)。前端 `AccessibilityMap` / `FacilitiesExplorer` / `PatientResources` 都应使用这张表。

### 6. 其它

- `README.txt`：旧版的文字说明，可以保留做历史文档。
- `a.ipynb`：ETL / 数据处理 notebook 的原始命名——**未在本仓库中找到实际内容**（仅有 0 字节的 `b.ipynb` 和 `build_validation_data.ipynb` 占位文件）。
- 其他前端工程文件（如 `index.html` 等）属于 Vue/Vite 项目的前端入口，不在数据处理范围内。
