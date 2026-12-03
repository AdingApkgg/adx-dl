# IP 地区数据

社区站使用官方 ip2region JavaScript 绑定读取其公开 IPv4 和 IPv6 XDB。默认数据固定到 [v3.19.0](https://github.com/lionsoul2014/ip2region/releases/tag/v3.19.0) 的提交 `d003e9ea1cbce169488cea7d7de3ac6d6fd00249`，构建脚本校验文件长度和 SHA-256。 [上游数据说明](https://github.com/lionsoul2014/ip2region/tree/d003e9ea1cbce169488cea7d7de3ac6d6fd00249/data)

生产 Docker 镜像在构建时准备数据。运行时在工作目录的 `ip-location-data` 读取，仅返回 XDB 的 ISO 两字母代码。文件位于服务端目录，浏览器可以使用手填或 GPS 覆盖 IP 的近似结果。

在社区站目录准备独立开发数据并测试两个真实数据库：

```sh
bun ops/geolocation/fetch-ip2region.ts ip-location-data
IP_LOCATION_TEST_DATA_DIR=ip-location-data bun test src/server/location/ip-country.test.ts
```

第三方许可与版权归属见 `ip2region-LICENSE.txt`，来自同一上游提交。
