# 津巴布韦2001—2019年火灾影响下土壤侵蚀时空演变交互式地图集

制图 王新亚。中国科学院大学现代地图学课程公开数据版。

[在线访问课程地图集](https://xinya2042-eng.github.io/zimbabwe-fire-erosion-atlas/)

## 运行

本项目以 GitHub Pages 从 `main` 分支根目录部署。静态入口为 `index.html`，地图与框选统计均在浏览器执行。支持 HTTP Range 的静态服务可用于本地预览。截图和 CSV 可从地图界面下载。

## 公开数据和图件

- **侵蚀**。Vieira、Borrelli、Scarpa、Liakos、Ballabio 和 Panagos，*Global Dataset of cumulative post fire soil erosion estimates (2001–2019)*。[Zenodo 原始发布](https://doi.org/10.5281/zenodo.17404150) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [论文](https://doi.org/10.1038/s41561-025-01876-0)。来源 90.zip。两份 19 波段 Float32 GeoTIFF，年度标签为 2001—2019，EPSG:6933，200 m，每格 0.04 km²，源 NoData 为 -999。[200 m 产品元数据](https://edoc.unibas.ch/entities/publication/4d35310c-289a-44d9-bbb3-a834191c38af)将此产品的单位标为 Mg，TIFF 波段没有独立的单位标签。保留发布数值及 Mg，均值指有效像元的质量均值。论文和 ESDAC 的 1 km 产品使用的面积归一化速率口径另见原文。衍生 COG NoData 为 -9999。
- **行政区**。geoBoundaries gbOpen/ZWE/ADM1，2020，ZWE-ADM1-88200057。编制者 ZIMSTAT、Central Statistics Office、OCHA ROSEA。许可 CC BY 3.0 IGO。津巴布韦统计范围采用该省界并集。原始来源和许可链接见 `data/references.json`。[数据目录](https://www.geoboundaries.org/api) · [许可](https://creativecommons.org/licenses/by/3.0/igo/)
- **参照**。Natural Earth 1:10m 城市与河流。公共领域，裁取区域子集并保留署名。[来源与许可](https://www.naturalearthdata.com/about/terms-of-use/)
- GloREDa 和 GLC_FCS30D 仅用于独立背景。研究方法页附来源。两个产品的口径独立于 Vieira 等的侵蚀图层。[GloREDa](https://doi.org/10.5281/zenodo.8036998) · [GLC_FCS30D](https://zenodo.org/records/15063683)

## 统计口径

每年在当年 PRE/POST 都有效的像元上计算统计，使用公开省界，以像元中心归属，按 200 m 原始等面积像元计量。显示瓦片使用 EPSG:3857，保留原栅格和统计口径。火后情景包含历史火灾影响及恢复过程。跨年有效面积可能变化，曲线同时提供有效面积。分级断点跨年固定，火前、火后共用断点，差值分档以零为中心。热点定义为正增量样本的第 90 百分位及以上，页面同时提供达到阈值的年份数和有效估算年份数。该热点阈值是展示用相对指标。

## 独立复现

1. 将公开省界与 Natural Earth 区域子集的原始 JSON 放入 `source_cache/`。详见 `data/references.json` 和开发日志。
2. 执行 `python fetch_tile.py` 获取瓦片并校验官方 MD5。会生成可续传的分段缓存。
3. 执行 `python prepare_public.py --zip source_cache/90-range.zip --md5 573fe6fc0dedc9e7cbdef3c9c4c8a7f4 --units Mg`。脚本校验波段和网格，独立生成裁剪 COG、PMTiles、面积统计与热点图层。
4. 用 Node.js 24 执行 `node build.mjs` 生成 `app.js`。

框选按像元中心归属，在 COG 原始等面积网格统计有效面积、均值和阈值命中面积。全国趋势与年度 MODIS 统计使用预生成 JSON。

独立背景统计可用 background_land_cover.py 和 background_rain.py 复现，分别使用 2019 年 GLC_FCS30D 和 GloREDa 1 月、7 月。两项均采用 1 km 等面积网格的最近邻抽样，结果用于背景比较。

### MODIS 年度过火

NASA LP DAAC MODIS MCD64A1 Collection 6.1 月产品（2001—2019 年），无再分发限制。[产品说明和许可](https://developers.google.com/earth-engine/datasets/catalog/MODIS_061_MCD64A1)。用 `python build_burned.py . --project <EE 项目>` 复现，需要获准访问 Google Earth Engine 的项目以及 Earth Engine Python API、NumPy、Rasterio。下载缓存落在已忽略的 `source_cache/modis/`。年度面积按 500 m 等面积网格计算，累积值为卫星检出年数。平均增量仅统计当年检出过火且有有效侵蚀增量的网格。原始侵蚀估算未重算。

## 课程材料

- [Vibe Mapping 实践日志](DEVELOPMENT_LOG_CN.md)
- [10 项制图规范自查](CHECKLIST_CN.md)
- [作品截图](screenshots/)

项目源代码采用 MIT 许可。第三方软件和数据分别沿用各自许可。

