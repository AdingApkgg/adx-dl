# GPS 地区边界数据

浏览器向用户取得位置后，加载同源静态文件
`/geo/country-regions-ne-5.1.2.json`，在本机判断国家或地区。
浏览器只取得国家或地区代码。坐标只在本机处理。用户已开启实时地区公开时，
可把本次预览的代码用于当前会话的短期显示。资料设置保存的是公开开关和精度。

数据来自 [Natural Earth v5.1.2][release] 的 1:50m Admin 0 Map Units。
Natural Earth 数据属于[公有领域][terms]，该数据集使用其默认边界表达。
文件保留地区代码、几何和查找所需边框，为适合浏览器的大小将坐标按
0.0001° 量化并对环编码坐标差。数据精度有限，部分海岸、边界、海上或岛屿坐标可能需要手动填写。

```sh
curl --fail --show-error --silent --proto '=https' \
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_admin_0_map_units.geojson' \
  --output /tmp/ne_50m_admin_0_map_units.geojson
python3 apps/community/ops/geolocation/generate-country-boundaries.py \
  /tmp/ne_50m_admin_0_map_units.geojson \
  apps/community/public/geo/country-regions-ne-5.1.2.json
```

生成器先验证上游 SHA-256 `b8d421aca6e9e08e8cdf09cc26af111cc3e0deba4fe915611d58ade71e8a4db0`。
复核现有产物时可在生成命令末尾加 `--check`。更新数据版本时同时更新
产物文件名和 `src/client/lib/gps-region.ts` 的静态资源路径。

[release]: https://github.com/nvkelso/natural-earth-vector/releases/tag/v5.1.2
[terms]: https://www.naturalearthdata.com/about/terms-of-use/
