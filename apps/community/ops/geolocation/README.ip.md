# IP 地区数据

社区站使用官方 ip2region JavaScript 绑定读取其公开 IPv4 和 IPv6 XDB。默认数据固定到 [v3.19.0](https://github.com/lionsoul2014/ip2region/releases/tag/v3.19.0) 的提交 `d003e9ea1cbce169488cea7d7de3ac6d6fd00249`，构建脚本校验文件长度和 SHA-256。 [上游数据说明](https://github.com/lionsoul2014/ip2region/tree/d003e9ea1cbce169488cea7d7de3ac6d6fd00249/data)

生产 Docker 镜像在构建时准备数据。运行时从服务端目录 `ip-location-data` 读取，
按文件实际提供的数据返回 ISO 两字母代码、省州和城市。IP 定位按当前网络出口估算。

账号开启相关选项后，上线时根据当前连接识别一次，成功结果存入 PostgreSQL
供公开主页展示。谱面评论、论坛、公开聊天室和私信在发送时分别保存识别结果。
这些记录只存地区代码、允许公开的地区层级、系统和浏览器名称及时间。读取时按当前设置过滤，
关闭选项或降低精度时会清除相应字段。私信记录随消息的会话权限读取。

在社区站目录准备独立开发数据并测试两个真实数据库：

```sh
bun ops/geolocation/fetch-ip2region.ts ip-location-data
IP_LOCATION_TEST_DATA_DIR=ip-location-data bun test src/server/location/ip-country.test.ts
```

第三方许可与版权归属见 `ip2region-LICENSE.txt`，来自同一上游提交。
