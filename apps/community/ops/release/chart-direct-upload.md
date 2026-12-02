# 谱面 B2 直传

浏览器确认发布后才解包和请求签名。签名只允许向 `chart-staging/<session>/<sha256>` 写入指定长度和 SHA-256 的散文件，15 分钟过期。发布 API 只接收 JSON 清单和会话 ID。校验读取谱文、曲绘和少量文件头，其他文件使用 B2 的同桶版本复制。发布清单和 CAS 引用仍由 PostgreSQL 保存。

上线前在隔离 B2 桶用浏览器核对签名 PUT、错误摘要或长度被拒、HEAD 返回完整 SHA-256 和版本、固定版本 Range GET 及 CopyObject 的结果。网站启用当前 B2 配置后，旧的谱包 POST 会要求刷新页面。

在生产桶保留现有下载 CORS，另加只允许 `https://adxc.saop.cc` 的 `s3_put`。放行请求头 `content-type`、`content-disposition`、`cache-control`、`x-amz-checksum-sha256`。浏览器从 Blob 生成 Content-Length。

只对 `chart-staging/` 加生命周期规则，上传 1 天后隐藏，隐藏 1 天后删除。完成发布时服务直接删除本次用到的暂存版本。生命周期覆盖断线、放弃发布和重复 PUT 留下的临时版本。
